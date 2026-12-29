/**
 * What the window knows of each file it has on screen, by path (#1029).
 *
 * One file can be drawn twice: in the panel and in a pane, or in two panes. So what was read, the
 * save that is out and what happened on disk are kept once for the file and not once for each view,
 * beside the edit in `drafts.ts`. Two copies would be two answers to "what is this measured against",
 * and the one that lost would be saved over the other.
 */

import { useEffect, useSyncExternalStore } from "react";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { BASES, DRAFTS, filesChanged, filesVersion, noteReal, onFilesChanged } from "./drafts";

/**
 * Each file as it was last read, written or adopted. Its text is the `expected` a save sends and the
 * baseline the host's watch measures a change against, which have to be the same string.
 */
export const READS = new Map<string, api.TextFile>();

/** What the host says happened on disk to a file on screen, until it is taken, kept or undone. */
export const CHANGES = new Map<string, api.OpenFileChanged>();

/** Why a file is not watched. Save still compares the whole file, so only the early warning is lost. */
export const UNWATCHED = new Map<string, string>();

/** Saves that are out. A read waits for one, and no second save of the file starts. */
export const SAVES = new Map<string, Promise<void>>();

/**
 * Files whose last save was refused for another reason than a change on disk. Not saved by itself
 * again. Apart from `BASES`, which still has to say what the edit began on.
 */
export const REFUSED = new Set<string>();

/**
 * What the host is watching: the path asked for, and the path it resolved to, which is what its events
 * name. A map read the other way would never match for a file reached through a link.
 */
const WATCHED = new Map<string, string>();

/** The files each view has open. A file is watched while any view has it. */
const VIEWS = new Map<object, string[]>();

/** Draw again when anything here or an edit changes. */
export function useFileStates(): void {
  useSyncExternalStore(onFilesChanged, filesVersion);
}

/** Which view of a file speaks to its language server, which knows one text of it in each window. */
const SERVED = new Map<string, object>();

/** Whether `view` is the one: the first that asked, and the next one once that has gone. */
export function useServes(path: string, view: object): boolean {
  useEffect(() => {
    if (SERVED.has(path)) return;
    SERVED.set(path, view);
    filesChanged();
  });
  useEffect(
    () => () => {
      if (SERVED.get(path) !== view) return;
      SERVED.delete(path);
      filesChanged();
    },
    [path, view],
  );
  return SERVED.get(path) === view;
}

/** A change this window worked out by itself. It knows nothing of who made it. */
function changed(path: string, state: api.OpenFileState): api.OpenFileChanged {
  return {
    path,
    state,
    bytes: null,
    ts: new Date().toISOString(),
    attribution: { confidence: "unattributed", threads: [], sentence: "" },
  };
}

/** The edit began on another version than the one last read. */
export function otherBase(path: string): boolean {
  const base = BASES.get(path);
  return DRAFTS.has(path) && base !== undefined && base !== READS.get(path)?.text;
}

/**
 * A read landed. An edit kept from before was made on what the file held then, so where the file
 * holds something else now that is the question about a change on disk, and never a quiet new base:
 * the next save would write over a version nobody saw.
 */
export function landed(path: string, answer: api.TextFile): void {
  READS.set(path, answer);
  noteReal(path, answer.path);
  if (otherBase(path) && !CHANGES.has(path)) CHANGES.set(path, changed(answer.path, "differs"));
  filesChanged();
}

/** The host refused a save because the file holds something else: ask now, whoever is watching. */
export function saveFoundAnother(path: string): void {
  if (CHANGES.has(path)) return;
  CHANGES.set(path, changed(path, "differs"));
  filesChanged();
}

/** The person has decided, or there was nothing to decide: `file` is what is on disk now. */
export function adopted(path: string, file: api.TextFile): void {
  READS.set(path, file);
  if (DRAFTS.has(path)) BASES.set(path, file.text);
  CHANGES.delete(path);
  REFUSED.delete(path);
  filesChanged();
  if (!WATCHED.has(path)) return;
  // Replaces the entry rather than closing it first, which would leave a moment unwatched. A failure
  // costs the early warning and nothing else, over a screen that has just asked for a decision.
  void api
    .fsWatchOpen(path, file.text)
    .then((watched) => void (WATCHED.has(path) && WATCHED.set(path, watched.path)))
    .catch(() => {});
}

/** `view` has these files open now; none when it goes. */
export function viewing(view: object, paths: string[] | null): void {
  if (paths === null) VIEWS.delete(view);
  else VIEWS.set(view, paths);
  watchWhatIsOpen();
}

/** End the host's watch, unless the same file is open under another name: it keeps one for both. */
function letGo(path: string, resolved: string): void {
  if (![...WATCHED.values()].includes(resolved)) void api.fsWatchClose(path).catch(() => {});
}

/**
 * Watch exactly the files that are open. A file joins once it was read: the host is given that text as
 * the baseline, because one it read itself could already hold somebody's change.
 */
export function watchWhatIsOpen(): void {
  const open = new Set([...VIEWS.values()].flat());
  for (const path of open) {
    const text = READS.get(path)?.text;
    if (text === undefined || WATCHED.has(path)) continue;
    // Before the answer, so a second view cannot open a second watch.
    WATCHED.set(path, path);
    void api
      .fsWatchOpen(path, text)
      .then((watched) => {
        // Closed while this was on its way.
        if (!WATCHED.has(path)) return letGo(path, watched.path);
        WATCHED.set(path, watched.path);
        if (watched.watching) UNWATCHED.delete(path);
        else if (watched.not_watching !== null) UNWATCHED.set(path, watched.not_watching);
        // What it was already, for a change between the read and this.
        if (watched.state === "differs" || watched.state === "gone") {
          CHANGES.set(path, changed(watched.path, watched.state));
        }
        filesChanged();
      })
      .catch((e) => {
        WATCHED.delete(path);
        UNWATCHED.set(path, describeError(e));
        filesChanged();
      });
  }
  for (const [path, resolved] of [...WATCHED]) {
    if (open.has(path)) continue;
    WATCHED.delete(path);
    letGo(path, resolved);
  }
  for (const kept of [READS, CHANGES, UNWATCHED]) {
    for (const path of [...kept.keys()]) if (!open.has(path)) kept.delete(path);
  }
}

let hearers = 0;
let deaf = () => {};

/** Hear what moves on disk while any view is there: one listener, however many panes show a file. */
export function hearChanges(): () => void {
  if (hearers++ === 0) deaf = listen();
  return () => {
    if (--hearers === 0) deaf();
  };
}

/** An event about a path nobody has open can only be late, and is dropped. */
function listen(): () => void {
  let live = true;
  let release: (() => void) | null = null;
  void api
    .on<api.OpenFileChanged>(api.FILE_CHANGED_EVENT, (moved) => {
      for (const [path, resolved] of WATCHED) {
        if (resolved !== moved.path) continue;
        // Back to what was read last, which is not what an edit from before began on.
        if (moved.state !== "as_opened") CHANGES.set(path, moved);
        else if (!otherBase(path)) CHANGES.delete(path);
      }
      filesChanged();
    })
    .then((off) => {
      if (live) release = off;
      else off();
    });
  return () => {
    live = false;
    release?.();
  };
}
