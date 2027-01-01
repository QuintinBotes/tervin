/**
 * What every pane's header has, whatever the pane shows: its name and the field that renames it, its
 * place in its tab, a zoom, and Split, Close and the drag.
 *
 * Read here for a terminal's header (`PaneHead` in `TerminalPane.tsx`) and a file's (`FilePane.tsx`),
 * so a pane is named, split and moved in one way.
 */

import { useContext, useEffect, useRef, useState, type ComponentProps } from "react";
import type { PaneHeader } from "../design/tervin/PaneHeader";
import { formatChord } from "../lib/keymap";
import { listPanes, paneNameId } from "../lib/panes";
import { shownTabs } from "../lib/spaces";
import { useWorkspace, zoomHides } from "../lib/store";
import { PaneChromeContext } from "./panechrome";
import { t } from "../lib/strings";

type Shared =
  | "nameId"
  | "name"
  | "renamed"
  | "renameField"
  | "onRename"
  | "zoom"
  | "keyPrefix"
  | "split"
  | "focused"
  | "onSplit"
  | "onClose"
  | "onDragStart";

/** `refocus` gives the keyboard back to what the pane shows, once a rename is over. */
export function usePaneHead(
  paneId: string,
  active: boolean,
  refocus: () => void,
): Pick<ComponentProps<typeof PaneHeader>, Shared> {
  // Where this pane sits in its own tab, by the walk the pane chords step through. Null
  // while a pane is between tabs mid-move: a 1 there would be a claim about an order that
  // does not currently hold it.
  const ordinal = useWorkspace((s) => {
    const tab = s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
    if (!tab?.root) return null;
    return listPanes(tab.root).indexOf(paneId) + 1;
  });
  // The tab's tree rather than what is on screen: a zoom hides the siblings and leaves them.
  const split = useWorkspace((s) => {
    const tab = s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
    if (!tab?.root) return false;
    // One with another floating over it or docked beside it is one of several as well (#930).
    const shown = shownTabs(s);
    return listPanes(tab.root).length > 1 || (shown.length > 1 && shown.includes(tab));
  });
  const name = useWorkspace((s) => s.panes[paneId]?.name ?? null);
  // Two numbers rather than the object, so the selector's answer compares equal between
  // renders that changed nothing.
  const zoomHidden = useWorkspace((s) => zoomHides(s, paneId)?.hidden ?? 0);
  const zoomWaiting = useWorkspace((s) => zoomHides(s, paneId)?.waiting ?? 0);
  // The held keys of a sequence belong to the pane with the keyboard.
  const keyPrefix = useWorkspace((s) => (active ? s.pendingKeyPrefix : null));
  const asked = useWorkspace((st) => st.renamingPaneId === paneId);
  const chrome = useContext(PaneChromeContext);

  const [renaming, setRenaming] = useState<string | null>(null);
  /**
   * That this rename has already been answered. A ref because Escape moves focus back to the
   * pane, which fires `onBlur` synchronously with the handler still closed over the name
   * being abandoned; without it the blur put the abandoned name back.
   */
  const settled = useRef(false);
  useEffect(() => {
    settled.current = false;
    setRenaming(asked ? (useWorkspace.getState().panes[paneId]?.name ?? "") : null);
  }, [asked, paneId]);

  /** Take what was typed, or discard it, and give the keyboard back to the pane. */
  function commitRename(commit: boolean): void {
    if (settled.current || renaming === null) return;
    settled.current = true;
    const typed = renaming;
    setRenaming(null);
    useWorkspace.getState().setRenamingPane(null);
    if (commit) useWorkspace.getState().renamePane(paneId, typed);
    refocus();
  }

  const nameText = name ?? (ordinal === null ? t("workspaceDirectory.pane") : t("panehead.pane", { ordinal }));

  return {
    nameId: paneNameId(paneId),
    name: nameText,
    renamed: name !== null,
    onRename: () => useWorkspace.getState().setRenamingPane(paneId),
    renameField: renaming === null ? null : (
        <input
          className="font-mono"
          id={paneNameId(paneId)}
          data-testid="pane-head-rename"
          aria-label={t("panehead.paneName")}
          value={renaming}
          // Guarded, because this runs on every render of an open field and re-selecting
          // under the caret would make it unusable.
          ref={(el) => {
            if (el && document.activeElement !== el) {
              el.focus();
              el.select();
            }
          }}
          onChange={(e) => setRenaming(e.target.value)}
          // The pane's own mousedown would focus the terminal and take the keyboard out
          // of this field the instant it opened.
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename(true);
            else if (e.key === "Escape") commitRename(false);
            else return;
            e.preventDefault();
          }}
          onBlur={() => commitRename(true)}
          style={{
            flex: "none",
            width: 140,
            height: "20px",
            padding: "0 6px",
            background: "var(--terminal-card)",
            border: "1px solid var(--primary)",
            borderRadius: 6,
            color: "var(--terminal-foreground)",
            fontSize: "12px",
          }}
        />
      ),
    zoom: zoomHidden > 0 ? { hidden: zoomHidden, waiting: zoomWaiting } : null,
    keyPrefix: keyPrefix ? formatChord(keyPrefix) : null,
    split,
    focused: active,
    // Handed down by the Terminal surface. The quick window draws a pane outside any tab and passes
    // none, so it has no Split and no Close.
    onSplit: chrome ? () => chrome.split(paneId) : null,
    onClose: chrome && split ? () => chrome.close(paneId) : null,
    onDragStart: chrome ? (event) => chrome.beginDrag(paneId, event, event.currentTarget) : null,
  };
}
