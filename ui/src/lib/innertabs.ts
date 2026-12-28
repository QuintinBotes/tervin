/**
 * Tabs inside one split, and columns that scroll (#1030): the acts, each recorded for undo.
 *
 * What a tree with them looks like is `panes.ts`'s. That the pane with the keyboard is the one in
 * front is `spaces.ts`'s, inside every write to the store.
 */

import { mark, movable } from "./asides";
import { recorded } from "./layoutundo";
import {
  addInnerTab,
  innerTabs,
  joinInnerTabs,
  movePane,
  paneRects,
  setColumnWidth,
  type ColumnView,
  type PaneNode,
} from "./panes";
import type { Pane, useWorkspace } from "./store";
import { t } from "./strings";

type Store = typeof useWorkspace;

/** Give the tab holding `paneId` another tree, with `active` in it and the keyboard. */
function draw(store: Store, paneId: string, active: string, change: (root: PaneNode) => PaneNode, pane?: Pane): boolean {
  const tab = movable(store, paneId);
  if (!tab) return false;
  const root = change(tab.root);
  if (root === tab.root) return false;
  // Every pane may be a new component, and an unmarked one's teardown would close its shell.
  mark(tab.root);
  recorded(store, () =>
    store.setState((s) => ({
      tabs: s.tabs.map((one) => (one.id === tab.id ? { ...one, root, activePaneId: active, zoomedPaneId: null } : one)),
      ...(pane ? { panes: { ...s.panes, [pane.id]: pane } } : {}),
    })),
  );
  store.getState().setSurface("terminal");
  return true;
}

/** Open `pane` in front of `paneId`, in the same split. */
export function newInnerTab(store: Store, paneId: string, pane: Pane): boolean {
  return draw(store, paneId, pane.id, (root) => addInnerTab(root, paneId, pane.id), pane);
}

/** Put `paneId` in the tabs of the split before its own, or after it where it stands in the first. */
export function joinNeighbour(store: Store, paneId: string): void {
  const tab = movable(store, paneId);
  if (tab && !draw(store, paneId, paneId, (root) => joinInnerTabs(root, paneId))) {
    store.getState().pushNotice(t("innerTabs.noNeighbour"));
  }
}

/** Stand `paneId` beside the panes it was one of the tabs with. */
export function leaveInnerTabs(store: Store, paneId: string): void {
  const tab = movable(store, paneId);
  if (!tab) return;
  const beside = innerTabs(tab.root, paneId)?.find((id) => id !== paneId);
  if (!beside) return store.getState().pushNotice(t("innerTabs.none"));
  draw(store, paneId, paneId, (root) => movePane(root, paneId, beside, "right"));
}

/** Set how wide the columns of a split are, by its divider. */
export function columnsTo(store: Store, splitId: string, px: number): void {
  recorded(
    store,
    () =>
      store.setState((s) => ({
        tabs: s.tabs.map((tab) => (tab.root ? { ...tab, root: setColumnWidth(tab.root, splitId, px) } : tab)),
      })),
    true,
  );
}

/** Keep where a split of columns came to rest, and nothing where it is where it was. */
export function columnsAt(store: Store, splitId: string, view: ColumnView): void {
  const was = store.getState().columnViews[splitId];
  if (was && Math.abs(was.left - view.left) < 1e-3 && Math.abs(was.width - view.width) < 1e-3) return;
  store.setState((s) => ({ columnViews: { ...s.columnViews, [splitId]: view } }));
}

/** The pane the keyboard goes to where the one that has it was scrolled out of sight; null where it was not. */
export function insteadOf(node: PaneNode, paneId: string, view: ColumnView): string | null {
  const rects = paneRects(node, { [node.id]: view });
  if (rects.find((one) => one.paneId === paneId)?.w !== 0) return null;
  const most = rects.reduce((a, b) => (b.w > a.w ? b : a));
  return most.w > 0 ? most.paneId : null;
}
