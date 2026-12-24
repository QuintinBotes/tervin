/**
 * Reopening a tab or pane that was closed a moment ago (#563).
 *
 * What comes back is the arrangement and the output, never the process: the shell that
 * wrote the output ended when its pane closed, and a program a pane was opened with is not
 * started again, because running something on a press that asked only to undo a close is a
 * command nobody typed. Each reopened pane is a new shell in the old directory, under its old
 * output drawn faint, and a line saying both (`TerminalPane`'s `reopenedBanner`).
 *
 * A closed tab is kept in the session format, so the reopen goes through `planRestore` like a
 * launch does and the two cannot disagree about what a pane is. The output stays in memory for
 * `REOPEN_WINDOW_MS` and is never written anywhere: it is this window's, and it goes with it.
 */

import { buildSnapshot, type SessionSnapshot, type SnapshotSource } from "./session";
import { deserialise, leaf, listPanes, serialise, splitPane, type PaneNode } from "./panes";

/** How long a closed tab or pane can be brought back: Warp's minute. */
export const REOPEN_WINDOW_MS = 60_000;

/** At most this many closes are held, the newest first. */
const KEPT = 10;

export interface ClosedArrangement {
  closedAt: number;
  /** The tab as a session holds it; for one pane, a tab of that pane alone. */
  snapshot: SessionSnapshot;
  /** Each pane's serialised output, by its saved id. Absent for a pane at a password prompt. */
  output: Record<string, string>;
  /** Set when one pane was closed: the tab it was in, and that tab's tree just before. */
  pane?: { tabId: string; tree: string; paneId: string };
}

type Source = SnapshotSource & { panes: Record<string, { secureInput?: boolean }> };

/**
 * What closing `paneIds` in `tab` would lose, captured before it is lost.
 *
 * The program, its arguments and anything that would start or reattach a process are dropped
 * here, so nothing downstream can run them.
 */
function capture(
  state: Source,
  tab: Source["tabs"][number],
  root: PaneNode,
  serialisePane: (paneId: string) => string | null,
  now: number,
): ClosedArrangement | null {
  const snapshot = buildSnapshot(
    { tabs: [{ ...tab, root }], activeTabId: tab.id, panes: state.panes },
    new Date(now).toISOString(),
  );
  if (snapshot.tabs.length === 0) return null;
  snapshot.panes = snapshot.panes.map(
    ({ program: _p, args: _a, heldCommand: _h, backendId: _b, agentSession: _s, remote: _r, ...plain }) =>
      plain,
  );
  const output: Record<string, string> = {};
  for (const { id } of snapshot.panes) {
    // A screen at a password prompt is not kept, as `saveSession` does not keep one.
    const body = state.panes[id]?.secureInput ? null : serialisePane(id);
    if (body) output[id] = body;
  }
  return { closedAt: now, snapshot, output };
}

/** A tab about to be closed, or null when it holds nothing a reopen could bring back. */
export function closedTab(
  state: Source,
  tabId: string,
  serialisePane: (paneId: string) => string | null,
  now: number,
): ClosedArrangement | null {
  const tab = state.tabs.find((t) => t.id === tabId);
  return tab?.root ? capture(state, tab, tab.root, serialisePane, now) : null;
}

/** A pane about to be closed, with where it stood in its tab. */
export function closedPane(
  state: Source,
  paneId: string,
  serialisePane: (paneId: string) => string | null,
  now: number,
): ClosedArrangement | null {
  const tab = state.tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
  if (!tab?.root) return null;
  const entry = capture(
    state,
    { ...tab, activePaneId: paneId, zoomedPaneId: null },
    leaf(paneId),
    serialisePane,
    now,
  );
  return entry && { ...entry, pane: { tabId: tab.id, tree: serialise(tab.root), paneId } };
}

/** `list` with `entry` in front, past entries dropped and the length bounded. */
export function remembered(
  list: ClosedArrangement[],
  entry: ClosedArrangement | null,
  now: number,
): ClosedArrangement[] {
  const live = list.filter((e) => now - e.closedAt < REOPEN_WINDOW_MS);
  return (entry ? [entry, ...live] : live).slice(0, KEPT);
}

/**
 * The tree a reopened pane goes back into, or null when its tab is gone.
 *
 * The tree from before the close when the tab still holds exactly the panes it held then, so
 * the pane comes back where it was and at its size. Otherwise, beside the tab's focused pane,
 * because a tree that has changed since has no place that is the old one.
 */
export function treeWithPane(
  pane: NonNullable<ClosedArrangement["pane"]>,
  current: { root: PaneNode | null; activePaneId: string | null } | undefined,
  newId: string,
): PaneNode | null {
  if (!current?.root) return null;
  const now = listPanes(current.root);
  const before = deserialise(pane.tree, (id) => id);
  const others = before ? listPanes(before).filter((id) => id !== pane.paneId) : [];
  if (others.length === now.length && others.every((id) => now.includes(id))) {
    const restored = deserialise(pane.tree, (id) => (id === pane.paneId ? newId : id));
    if (restored) return restored;
  }
  const beside =
    current.activePaneId && now.includes(current.activePaneId) ? current.activePaneId : now[0]!;
  return splitPane(current.root, beside, "row", newId);
}
