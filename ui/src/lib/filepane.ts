/**
 * Panes that show a file instead of a terminal (#1029): how one is made, opened and pointed at
 * another file. What such a pane is, is `PaneContent` in `session.ts`; what it draws is
 * `components/FilePane.tsx`.
 *
 * Nothing here can reach a shell. A pane without a session has no entry among the terminals, which
 * is what refuses it every write; {@link showsFile} is for the features that would otherwise take it
 * for the terminal in front.
 */

import type { FileContent } from "./session";
import { useWorkspace, type Pane } from "./store";
import { followed } from "./tmuxtabs";

const nameOf = (path: string): string => path.split("/").pop() || path;

/** The file a pane shows, or null for a terminal and for no pane. */
export const showsFile = (panes: Record<string, Pane>, paneId: string | null | undefined): string | null =>
  (paneId ? panes[paneId]?.content?.path : undefined) ?? null;

/**
 * A pane on `path`. Its folder is the open project where the file is in it, because the project
 * follows the pane in focus and the host reads and writes inside that project alone.
 */
export function filePane(path: string, line?: number): Pane {
  const root = useWorkspace.getState().environment?.project_root;
  return {
    id: crypto.randomUUID(),
    title: nameOf(path),
    cwd: root && path.startsWith(`${root}/`) ? root : path.slice(0, path.lastIndexOf("/")) || "/",
    content: { kind: "file", path },
    ...(line === undefined ? {} : { fileLine: { path, line } }),
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/** Open a file beside the pane in focus. In a tab of its own where tmux arranges the one in front. */
export function openFileInSplit(path: string, line?: number): void {
  const s = useWorkspace.getState();
  s.setSurface("terminal");
  const tab = s.tabs.find((one) => one.id === s.activeTabId);
  if (!tab || tab.tmuxCc || followed(s, tab.activePaneId)) s.addTab();
  useWorkspace.getState().splitFocusedPane("row", filePane(path, line));
}

/** Show another file in this pane: a link followed in it, or its file under a new name. */
export function setPaneFile(paneId: string, path: string, line?: number): void {
  useWorkspace.setState((s) => {
    const pane = s.panes[paneId];
    if (!pane?.content) return {};
    const content: FileContent = { kind: "file", path };
    return {
      panes: {
        ...s.panes,
        [paneId]: { ...pane, content, title: nameOf(path), fileLine: line === undefined ? undefined : { path, line } },
      },
    };
  });
}
