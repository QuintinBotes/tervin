const heard = new Set<() => void>();
let changes = 0;

/** Say that what is kept about an open file has changed, to every view that draws one. */
export function filesChanged(): void {
  changes += 1;
  for (const hear of [...heard]) hear();
}

export function onFilesChanged(hear: () => void): () => void {
  heard.add(hear);
  return () => void heard.delete(hear);
}

/** A number that is another one after each change: what `useSyncExternalStore` compares. */
export const filesVersion = (): number => changes;

/** Tells whoever draws a file, because one file can be on screen twice (#1029). */
class Drafts extends Map<string, string> {
  override set(path: string, text: string): this {
    if (this.get(path) === text) return this;
    super.set(path, text);
    filesChanged();
    return this;
  }
  override delete(path: string): boolean {
    const had = super.delete(path);
    if (had) filesChanged();
    return had;
  }
  override clear(): void {
    super.clear();
    filesChanged();
  }
}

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
 *
 * The host is told which files these are, because it is what asks before Tervin quits (#1025).
 */
export const DRAFTS: Map<string, string> = new Drafts();

/** Files edited somewhere that keeps its own text: a notebook, a spec. */
const HELD = new Map<object, string>();

/** `path` has an unsaved edit, until what this returns is called. */
export function holdUnsaved(path: string): () => void {
  const hold = {};
  HELD.set(hold, path);
  filesChanged();
  return () => {
    HELD.delete(hold);
    filesChanged();
  };
}

/**
 * What the file held when each edit began, or when Tervin last wrote it. An edit whose base is not what
 * the file holds now is never saved by itself: the disk has something the person has not decided about.
 * An entry with no edit in {@link DRAFTS} means nothing, and the next edit writes over it.
 */
export const BASES = new Map<string, string>();

/** Whether `path` is `at`, or is inside it. */
export function isUnder(path: string, at: string): boolean {
  return path === at || path.startsWith(`${at}/`);
}

/** The file each read path turned out to be, after links, as the host answered it. */
const REAL = new Map<string, string>();

export function noteReal(path: string, real: string): void {
  if (path === real) REAL.delete(path);
  else REAL.set(path, real);
}

/** `path` as it is spelled at or inside `at`, by its own name or by the file it is; else null. */
function spelledUnder(path: string, at: string): string | null {
  const real = REAL.get(path);
  return isUnder(path, at) ? path : real !== undefined && isUnder(real, at) ? real : null;
}

/** Every path with an unsaved edit to a file at or inside `at`, a link to one included. */
export function unsavedUnder(at: string): string[] {
  return [...DRAFTS.keys()].filter((path) => spelledUnder(path, at) !== null);
}

/** Every file with an unsaved edit, as the host last named it. */
export function unsavedFiles(): string[] {
  return [...DRAFTS.keys()].map((path) => REAL.get(path) ?? path);
}

/** The same, with what a notebook or a spec holds: everything that closing this window would lose. */
export function unsavedHere(): string[] {
  return [...new Set([...unsavedFiles(), ...HELD.values()])];
}

/**
 * Carry every edit at or inside `from` to the same place under `to`. Answers the paths left
 * where they were, because an edit is already kept under the new name.
 */
export function moveDrafts(from: string, to: string): string[] {
  return unsavedUnder(from).filter((path) => {
    const there = to + spelledUnder(path, from)!.slice(from.length);
    if (DRAFTS.has(there)) return true;
    DRAFTS.set(there, DRAFTS.get(path)!);
    const base = BASES.get(path);
    if (base === undefined) BASES.delete(there);
    else BASES.set(there, base);
    DRAFTS.delete(path);
    return false;
  });
}
