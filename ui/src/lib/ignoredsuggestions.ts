/**
 * The commands a person said not to suggest again (#972).
 *
 * In a `kv` row of their own and not in `settings.toml`: they are command lines out of the
 * history, which can hold a token, and that file is one people commit. Settings lists them.
 */

import { useSyncExternalStore } from "react";
import * as api from "./api";
import { describeError, useWorkspace } from "./store";

export const IGNORED_SUGGESTIONS_KEY = "suggestions.ignored";

/** Null until the row has been read, so nothing ignored is drawn in the moment before it is. */
let ignored: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function publish(next: ReadonlySet<string>): void {
  ignored = next;
  for (const listener of listeners) listener();
}

async function read(): Promise<Set<string>> {
  const stored = await api.settingsGet(IGNORED_SUGGESTIONS_KEY);
  try {
    const list: unknown = JSON.parse(stored ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((c) => typeof c === "string") : []);
  } catch {
    // Not a list of commands, so there is nothing in it to keep.
    return new Set();
  }
}

/**
 * One read or write at a time, each over the row as it stands, so an old read never lands on a
 * newer write.
 *
 * shortcut: two windows ignoring a command within the same few milliseconds keep one of them; a
 * command of the host's own that adds one name is the answer if that is ever seen.
 */
let queue: Promise<void> = Promise.resolve();

/** Read the row, again if it was read before: another window may have written it. */
export function loadIgnoredSuggestions(): void {
  queue = queue.then(read).then(publish, () => {
    // A store that cannot be read ignores nothing, or its failure would end suggestions.
    if (ignored === null) publish(new Set());
  });
}

export const ignoredSuggestions = (): ReadonlySet<string> | null => ignored;

export function useIgnoredSuggestions(): ReadonlySet<string> | null {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, ignoredSuggestions);
}

export function setSuggestionIgnored(command: string, ignore: boolean): Promise<void> {
  const before = ignored ?? new Set<string>();
  publish(changed(before, command, ignore));
  queue = queue.then(async () => {
    try {
      const next = changed(await read(), command, ignore);
      await api.settingsSet(IGNORED_SUGGESTIONS_KEY, JSON.stringify([...next]));
      publish(next);
    } catch (e) {
      publish(changed(ignored ?? before, command, !ignore));
      useWorkspace.getState().pushNotice(describeError(e));
    }
  });
  return queue;
}

function changed(from: ReadonlySet<string>, command: string, ignore: boolean): Set<string> {
  const next = new Set(from);
  if (ignore) next.add(command);
  else next.delete(command);
  return next;
}
