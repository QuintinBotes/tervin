import { useEffect, useRef, useState } from "react";
import { attachedRenderers } from "../../components/TerminalPane";
import * as api from "../../lib/api";
import { readFrames } from "../../lib/framesample";
import { rendererFellBack } from "../../lib/renderer";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

/**
 * Who holds this window's panes, in a word and a sentence, or null before the environment
 * answers. No word while the daemon has not yet answered this window's question.
 */
export type DaemonState = { state: "connected" | "ownedHere" | "lost" | "unreachable" | null; sentence: string } | null;

/**
 * The supervisor's three states, as `HealthDot` said them before spec 048 moved them here.
 *
 * `lost` is read first and whatever the kind, because it is the field that moves after the
 * snapshot was taken: the kind stays `daemon` when the connection goes, and a reader that
 * asked about the kind first would say "connected" over a daemon nothing can reach.
 */
export function daemonState(supervisor: api.SupervisorStatus | null, asked: api.DaemonStatus | null = null): DaemonState {
  if (!supervisor) return null;
  if (supervisor.lost) return { state: "lost", sentence: t("diagnostics.daemon.lost", { reason: supervisor.lost }) };
  if (supervisor.kind === "daemon") {
    const socket = supervisor.socket ?? "";
    // Connected only on a reply: a handshake at launch says nothing about now (spec 016 E7).
    if (asked?.kind !== "daemon") return { state: null, sentence: t("diagnostics.daemon.asking", { socket }) };
    if (!asked.reachable) {
      return { state: "unreachable", sentence: t("diagnostics.daemon.unreachable", { socket, reason: asked.error ?? "" }) };
    }
    return { state: "connected", sentence: t("diagnostics.daemon.connected", { socket }) };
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
  const panes = useWorkspace((s) => s.panes);
  // What this window has lost of the daemon: an answer given before a loss says nothing about now.
  const losses = `${supervisor?.lost ?? ""} ${Object.values(panes).filter((pane) => pane.supervisorLost).length}`;
  const [answer, setAnswer] = useState<{ status: api.DaemonStatus; losses: string } | null>(null);
  const asked = answer?.losses === losses ? answer.status : null;
  const [drawn, setDrawn] = useState(() => ({ ...readFrames(), renderers: attachedRenderers() }));
  const daemonKind = supervisor?.kind ?? null;
  const daemonSocket = supervisor?.socket ?? "";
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

  // Asked again every few seconds while Diagnostics is open, each on its own connection.
  useEffect(() => {
    if (daemonKind !== "daemon") return;
    let here = true;
    const setAsked = (status: api.DaemonStatus) => setAnswer({ status, losses });
    const ask = () => void api.daemonStatus().then(
      (value) => here && setAsked(value),
      (error: unknown) => here && setAsked({ kind: "daemon", socket: daemonSocket, reachable: false, panes: [], error: describeError(error) }),
    );
    ask();
    const timer = setInterval(ask, 5000);
    return () => { here = false; clearInterval(timer); };
  }, [daemonKind, daemonSocket, losses]);

  // The frame counts live outside React and are read here once a second.
  useEffect(() => {
    const timer = setInterval(() => setDrawn({ ...readFrames(), renderers: attachedRenderers() }), 1000);
    return () => clearInterval(timer);
  }, []);

  function rebuild(): void {
    setRebuilding(true);
    void api.pathIndexRebuild().then(
      (value) => live.current && setIndex({ value }),
      (error: unknown) => live.current && setIndex({ problem: describeError(error) }),
    ).finally(() => { if (live.current) setRebuilding(false); });
  }

  const running = tasks.filter((task) => task.state === "running").length;
  // A pane keeps its id after its connection is lost, to be reattached; it is not attached now.
  const here = new Set(Object.values(panes).filter((pane) => !pane.supervisorLost).map((pane) => pane.backendId));
  const elsewhere = asked?.kind === "daemon" && asked.reachable
    ? asked.panes.filter((pane) => pane.alive && !here.has(pane.pane_id)).length : 0;
  const fell = rendererFellBack();
  return {
    daemon: daemonState(supervisor, asked),
    orphans: elsewhere === 0 ? null : t("diagnostics.daemon.notAttached", { n: elsewhere }),
    renderer: {
      name: drawn.renderers.length === 0 ? t("diagnostics.renderer.none") : drawn.renderers.join(", "),
      fellBack: fell ? t("diagnostics.renderer.fellBack", { to: fell.to }) : null,
      frames: drawn.frames === 0 ? t("diagnostics.renderer.idle")
        : t("diagnostics.renderer.frames", { n: drawn.frames, late: drawn.late }),
      panes: t("diagnostics.renderer.panes", { n: Object.keys(panes).length }),
    },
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
