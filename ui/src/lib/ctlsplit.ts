/**
 * `tervin ctl split-pane` in the window (#924): a pane beside the one that asked.
 *
 * Not `splitFocusedPane`, whose two habits are the two this may not have: it splits the pane the
 * person is in, and it takes the keyboard to the new one. Nothing here changes the tab in front,
 * the focused pane or a zoom. The host has already read which pane asked from the caller's
 * process, put it to Tervin Rules, recorded it and counted it.
 */

import { flushSync } from "react-dom";
import type { CtlWindowAct } from "./api";
import { recorded } from "./layoutundo";
import { beginPaneMove, holdingKeyboard } from "./panemove";
import { listPanes, splitPane } from "./panes";
import type { Pane, useWorkspace } from "./store";
import { followed } from "./tmuxtabs";

/** Whether the pane was opened; false where tmux arranges the tab, and nothing changed. */
export function splitBeside(
  store: typeof useWorkspace,
  paneId: string,
  asked: NonNullable<CtlWindowAct["split"]>,
  makePane: (cwd: string) => Pane,
): boolean {
  const s = store.getState();
  const tab = s.tabs.find((each) => each.root && listPanes(each.root).includes(paneId));
  if (!tab?.root) return false;
  const panes = listPanes(tab.root);
  if (tab.tmuxCc || panes.some((id) => followed(s, id))) return false;
  const pane: Pane = { ...makePane(asked.cwd), splitToken: asked.token };
  // The pane split becomes half of one, a new component: unmarked, its shell would end with it.
  for (const id of panes) beginPaneMove(id);
  const direction = asked.direction === "down" ? "column" : "row";
  // Recorded as the person's own split is, so ⌘Z takes away one they did not want.
  const add = () =>
    recorded(store, () =>
      store.setState((now) => ({
        tabs: now.tabs.map((each) =>
          each.id === tab.id && each.root
            ? { ...each, root: splitPane(each.root, paneId, direction, pane.id) }
            : each,
        ),
        panes: { ...now.panes, [pane.id]: pane },
      })),
    );
  holdingKeyboard(() => flushSync(add));
  return true;
}
