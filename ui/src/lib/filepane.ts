/**
 * Panes that show a file, an agent's conversation or a browser page instead of a terminal (#1029): how one is made,
 * opened and, for a file, pointed at another. What such a pane is, is `PaneContent` in `session.ts`;
 * what it draws is `components/FilePane.tsx`, `components/ThreadPane.tsx` or `components/PagePane.tsx`.
 *
 * Nothing here can reach a shell. A pane without a session has no entry among the terminals, which
 * is what refuses it every write.
 */

import { plainAddress, type FileContent, type PageContent, type PaneContent } from "./session";
import { useWorkspace, type Pane } from "./store";
import { t } from "./strings";
import { followed } from "./tmuxtabs";

const nameOf = (path: string): string => path.split("/").pop() || path;

/** An internet page's pane is not named by where it is, because a pane's name is written down. */
const pageName = ({ address, internet }: PageContent): string =>
  (!internet && address !== null && plainAddress(address)) || t("pagePane.name");

const titleOf = (content: PaneContent): string =>
  content.kind === "file"
    ? nameOf(content.path)
    : content.kind === "page"
      ? pageName(content)
      : (useWorkspace.getState().threads[content.threadId]?.title ?? t("threadPane.name"));

/**
 * A pane on `content`. Its folder is the open project and never the file's or the agent's own: the
 * project follows the pane in focus, and what is in another one must not open that project to be read.
 * A conversation is named by its Thread, once that is known (`ThreadPane`).
 */
export function contentPane(content: PaneContent): Pane {
  const { environment } = useWorkspace.getState();
  return {
    id: crypto.randomUUID(),
    title: titleOf(content),
    cwd: environment?.project_root ?? "/",
    content,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/** Open a file beside the pane in focus. */
export function openFileInSplit(path: string, line?: number): void {
  openInSplit({ ...contentPane({ kind: "file", path }), ...(line === undefined ? {} : { fileLine: { path, line } }) });
}

/** Open a Thread's conversation beside the pane in focus. It starts nothing and selects nothing. */
export function openThreadInSplit(threadId: string): void {
  openInSplit(contentPane({ kind: "thread", threadId }));
}

/** Open a browser page beside the pane in focus. The person's act: no verb, tool or layout calls it. */
export function openPageInSplit(address: string, internet: boolean): void {
  openInSplit(contentPane({ kind: "page", address: address.trim(), internet }));
}

/** The address for an internet page that came back without one. */
export function setPageAddress(paneId: string, address: string): void {
  useWorkspace.setState((s) => {
    const pane = s.panes[paneId];
    if (pane?.content?.kind !== "page") return {};
    return { panes: { ...s.panes, [paneId]: { ...pane, content: { ...pane.content, address } } } };
  });
}

/** In a tab of its own where tmux arranges the one in front. */
function openInSplit(pane: Pane): void {
  const s = useWorkspace.getState();
  s.setSurface("terminal");
  const tab = s.tabs.find((one) => one.id === s.activeTabId);
  if (!tab || tab.tmuxCc || followed(s, tab.activePaneId)) s.addTab();
  useWorkspace.getState().splitFocusedPane("row", pane);
}

/** Show another file in this pane: a link followed in it, or its file under a new name. */
export function setPaneFile(paneId: string, path: string, line?: number): void {
  useWorkspace.setState((s) => {
    const pane = s.panes[paneId];
    if (pane?.content?.kind !== "file") return {};
    const content: FileContent = { kind: "file", path };
    return {
      panes: {
        ...s.panes,
        [paneId]: { ...pane, content, title: nameOf(path), fileLine: line === undefined ? undefined : { path, line } },
      },
    };
  });
}
