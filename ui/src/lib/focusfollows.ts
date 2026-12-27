/**
 * The keyboard follows the pointer from pane to pane (#978). Off unless Settings turns it on.
 *
 * One listener on the window rather than one a pane, because what matters is whether the
 * pointer itself moved: WebKit sends a move to whatever a split, a zoom or a closing column
 * puts under a pointer that is standing still, and the keyboard must not go there.
 */

import { overlayOpen, useWorkspace } from "./store";

/** Something is drawn over the panes that the store does not hold: a pane's own menu or question. */
const LAYER = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';

/** Text is being typed somewhere that is not a terminal: the prompt box, a name, a filter. */
function typingElsewhere(): boolean {
  const at = document.activeElement;
  return !!at?.matches("input, textarea, select, [contenteditable]") && !at.closest(".xterm");
}

/** Start following. Returns what stops it. */
export function followPointer(): () => void {
  // Of the screen, so moving the window under a still pointer is not a move either.
  let last: { x: number; y: number } | null = null;
  const onMove = (event: MouseEvent) => {
    const moved = last !== null && (last.x !== event.screenX || last.y !== event.screenY);
    last = { x: event.screenX, y: event.screenY };
    // A held button is a selection, a divider or a pane on its way somewhere.
    if (!moved || event.buttons !== 0) return;
    const pane = event.target instanceof Element ? event.target.closest("[data-pane]") : null;
    const id = pane?.getAttribute("data-pane");
    if (!id) return;
    const s = useWorkspace.getState();
    if (s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId === id) return;
    if (overlayOpen(s) || typingElsewhere() || document.querySelector(LAYER)) return;
    s.setActivePane(id);
  };
  window.addEventListener("mousemove", onMove, true);
  return () => window.removeEventListener("mousemove", onMove, true);
}
