/**
 * The panes currently on the alternate screen, and the readers watching that set.
 *
 * Moved out of `TerminalPane.tsx` (spec 051, T036) so the store can ask whether a pane is
 * showing a full-screen program without importing a component: broadcast leaves such a
 * pane out when it is switched on, from the chord and the palette alike, and the store is
 * where that is decided. `TerminalPane` publishes into this set from xterm's
 * `onBufferChange` and keeps `useAltScreen`, the React subscription, beside the terminal.
 *
 * A module-level set with its own listeners rather than a field in the workspace store,
 * for the reason the store's own pane records give: this is a property of the *terminal*
 * — xterm's buffer type — and the store is the record of what the workspace was asked
 * for.
 *
 * It is not per-frame state. `onBufferChange` fires when a program claims the grid and
 * again when it gives it back, which is twice per full-screen program.
 */

const altScreenPanes = new Set<string>();
/** Everything that wants telling when the set above changes. */
const altScreenListeners = new Set<() => void>();

/** Record the buffer a pane is on, and tell the readers only when it actually moved. */
export function publishAltScreen(paneId: string, alternate: boolean): void {
  if (altScreenPanes.has(paneId) === alternate) return;
  if (alternate) altScreenPanes.add(paneId);
  else altScreenPanes.delete(paneId);
  for (const listener of altScreenListeners) listener();
}

export function subscribeAltScreen(listener: () => void): () => void {
  altScreenListeners.add(listener);
  return () => altScreenListeners.delete(listener);
}

/** Whether a program has claimed the grid in this pane, as of the last buffer switch. */
export function isOnAltScreen(paneId: string): boolean {
  return altScreenPanes.has(paneId);
}
