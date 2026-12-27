/**
 * Edits that have been made and not yet written, by path.
 *
 * Outside React on purpose. The panel unmounts every time it is closed and every time
 * the workspace re-renders it away, and state that lived inside it would take the edit
 * with it — so this is what makes *Close* a safe key to press with an unsaved change on
 * screen. It is also what makes following a link out of a document and coming back
 * return the reader to their own text rather than to the file's.
 *
 * An entry is written on the first keystroke that differs from the file, removed when
 * the buffer comes back to matching it, removed on a save, and removed on a confirmed
 * discard. So the map holds exactly the files that have work in them, which is what
 * lets `edited` be a fact rather than a comparison the panel has to keep redoing — and
 * it is bounded by how many files somebody has edited without saving, which is a number
 * a person produces rather than a loop.
 *
 * It is deliberately not persisted anywhere. A draft that survived quitting Tervin would
 * be a second copy of somebody's file living in Tervin's own storage, out of sight of
 * git and of every tool they would look for it with; the honest lifetime for an
 * unwritten edit is the session it was typed in.
 *
 * In a module of its own because the explorer reads it too: a file it renames or moves to
 * the Trash can have an edit here with the panel closed.
 */
export const DRAFTS = new Map<string, string>();

/** Whether `path` is `at`, or is inside it. */
export function isUnder(path: string, at: string): boolean {
  return path === at || path.startsWith(`${at}/`);
}

/** Every path at or inside `at` that has an unsaved edit. */
export function unsavedUnder(at: string): string[] {
  return [...DRAFTS.keys()].filter((path) => isUnder(path, at));
}

/** Carry every edit at or inside `from` to the same place under `to`. */
export function moveDrafts(from: string, to: string): void {
  for (const path of unsavedUnder(from)) {
    DRAFTS.set(to + path.slice(from.length), DRAFTS.get(path)!);
    DRAFTS.delete(path);
  }
}
