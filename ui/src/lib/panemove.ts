/**
 * The mark that tells a pane's teardown it is being moved, not closed.
 *
 * `PaneTree` mirrors the pane tree in React elements and each tab's tree is rendered
 * inside its own `<div key={tab.id}>`, so every reshape moves a pane to a different place
 * in the element tree: a leaf becoming a split, a split collapsing back to a leaf, two
 * leaves exchanging pane ids, a leaf leaving for another tab. React cannot carry a
 * component across a move like that — it unmounts the old one and mounts a new one — and
 * `TerminalPane`'s unmount is where the shell is killed. Splitting a pane used to end the
 * shell you split, closing one half of a split ended the other half, and a detach written
 * without this would close the PTY it was asked to move.
 *
 * The terminal itself survives because it is held in a module-level map outside React.
 * What was missing is a way for the teardown to tell the two cases apart, and that is all
 * this file is: the store marks the panes in a tab whose tree it is about to change, and
 * `TerminalPane` reads the mark on the way down.
 *
 * *Read*, never consumed. React StrictMode unmounts and remounts a newly mounted
 * component in development, so a mark taken by the first teardown would be gone by the
 * second, and the second would close the shell the first preserved — a feature that works
 * in the shipped build and loses your session in `pnpm app`, which is the worst place for
 * a difference to live.
 *
 * A mark that is only read must never keep a shell alive after a real close, which is why
 * the reader pairs it with a second signal: the pane's record in the workspace.
 * `removePane` and `closeTab` delete that record before React unmounts the component, so
 * a genuine close always tears down — however many times the pane was moved beforehand —
 * and `endPaneMove` drops the mark on the way out.
 *
 * The pairing is also what makes over-marking free, and the store marks generously
 * because under-marking ends a shell and over-marking does nothing at all.
 */
const moving = new Set<string>();

/** A tree change is about to unmount this pane and mount it again somewhere else. */
export function beginPaneMove(paneId: string): void {
  moving.add(paneId);
}

/**
 * Whether this pane has been moved.
 *
 * Not "is being moved right now": there is no moment a synchronous reader could observe
 * that in, and bounding one with a timer would make whether a shell survives a question
 * about task ordering. It stays true until the pane is actually gone, and the reader's
 * second signal is what keeps that safe.
 */
export function paneIsMoving(paneId: string): boolean {
  return moving.has(paneId);
}

/** The pane is gone for good, so the mark has nothing left to protect. */
export function endPaneMove(paneId: string): void {
  moving.delete(paneId);
}
