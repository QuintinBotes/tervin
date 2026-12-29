/**
 * Whose macOS notices are muted, as the window draws it (#1011).
 *
 * The host decides what is held back, so which panes are in a muted project is its answer and not
 * this window's reading of a path. Nothing here is read by what draws or announces a waiting
 * agent: a mute reaches macOS's banner, sound and Dock, and the terminal's own bell tone.
 */

import { useEffect } from "react";
import { create } from "zustand";
import * as api from "./api";
import { listPanes } from "./panes";
import { describeError, useWorkspace, type Tab } from "./store";

export const useNoticeMutes = create<{
  projects: api.NoticeMutes | null;
  /** The host's ids of panes in a muted project. */
  panes: string[];
  /** Counted by the palette's row, so that Settings goes to the list of past notices. */
  past: number;
}>()(() => ({ projects: null, panes: [], past: 0 }));

let asked = 0;

async function read(): Promise<void> {
  const mine = ++asked;
  const [projects, panes] = await Promise.all([api.noticeMutes(), api.noticeMutedPanes()]);
  // Two answers can cross, and the later question has the newer one.
  if (mine === asked) useNoticeMutes.setState({ projects, panes });
}

/** Ask again whenever a pane opens or changes folder, and when any window changed a mute. */
export function useNoticeMuteReads(): void {
  const where = useWorkspace((s) =>
    JSON.stringify([
      s.environment?.project_root,
      ...Object.values(s.panes).map((pane) => [pane.backendId, pane.cwd]),
    ]),
  );
  useEffect(() => {
    // A mark that is late is asked for again at the next change; nothing waits on it.
    void read().catch(() => {});
  }, [where]);
  useEffect(() => {
    const heard = api.on(api.NOTICE_MUTES_EVENT, () => void read().catch(() => {}));
    return () => void heard.then((stop) => stop());
  }, []);
}

/** Mute the open project, by the name it was drawn under, or let a muted one through again. */
export async function muteProject(project: string, on: boolean): Promise<void> {
  try {
    await (on ? api.noticeProjectMute(project) : api.noticeProjectUnmute(project));
    await read();
  } catch (e) {
    useWorkspace.getState().pushNotice(describeError(e));
  }
}

/** What is muted of a tab: all of it by its own switch, all or some of it by a project's. */
export function tabMute(
  tab: Tab,
  panes: Record<string, { backendId?: string }>,
  muted: string[],
): "tab" | "project" | "some" | null {
  if (tab.muted) return "tab";
  const ids = tab.root ? listPanes(tab.root) : [];
  const held = ids.filter((id) => muted.includes(panes[id]?.backendId ?? "")).length;
  return held === 0 ? null : held === ids.length ? "project" : "some";
}

export function paneIsMuted(paneId: string): boolean {
  const s = useWorkspace.getState();
  return (
    s.tabs.some((tab) => tab.muted && tab.root && listPanes(tab.root).includes(paneId)) ||
    useNoticeMutes.getState().panes.includes(s.panes[paneId]?.backendId ?? "")
  );
}

export function showPastNotices(): void {
  useWorkspace.getState().setSurface("settings");
  useNoticeMutes.setState((s) => ({ past: s.past + 1 }));
}
