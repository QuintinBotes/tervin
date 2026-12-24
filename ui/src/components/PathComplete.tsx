/**
 * `@path` completion for the composer.
 *
 * Attaching a file to a prompt should not mean typing its path from memory, so
 * `@` opens a picker over the project's own file index — gitignore-aware, so it
 * offers source files rather than `node_modules`.
 *
 * The list is keyboard-first and never steals focus: arrows and Enter are handled
 * by the textarea's own key handler and forwarded here, because moving focus into
 * a dropdown mid-sentence loses the caret and the user's place.
 */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { describeError } from "../lib/store";

interface Props {
  /** Text after the `@`. */
  query: string;
  /** Scope completion to a directory — a pane's cwd relative to the project. */
  relativeTo?: string | null;
  /** Index of the highlighted row, owned by the caller so keys work in the input. */
  selected: number;
  onCount: (count: number) => void;
  onAccept: (path: string) => void;
}

/** The popover look: the picker is anchored at the caret by its caller, not centred. */
const POPUP = "tv overflow-hidden rounded-lg bg-popover text-popover-foreground ring-1 ring-foreground/10";

export function PathComplete({
  query,
  relativeTo,
  selected,
  onCount,
  onAccept,
}: Props) {
  const [results, setResults] = useState<api.Completion[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Debounced so a fast typist does not queue a request per character. The
  // backend reads an in-memory snapshot, so this is about IPC volume rather than
  // filesystem cost.
  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      void api
        .pathComplete(query, "files", relativeTo, 12)
        .then((next) => {
          if (cancelled) return;
          setResults(next);
          setError(null);
          onCount(next.length);
        })
        .catch((e) => {
          if (cancelled) return;
          setResults([]);
          setError(describeError(e));
          onCount(0);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, relativeTo, onCount]);

  // One row tall and over a text field, so the sentence is drawn at the list's own row
  // inset rather than a card's: it must not be taller than the list it replaces.
  if (error) {
    return (
      <div className={POPUP}>
        <div data-slot="empty-row" className="px-4 py-1 text-xs text-foreground" data-testid="path-complete-unread">
          Could not complete paths: {error}
        </div>
      </div>
    );
  }

  if (results.length === 0) {
    return (
      <div className={POPUP}>
        <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="path-complete-empty">
          {query
            ? `No file matches “${query}”. The index walks the open project and honours .gitignore.`
            : "Type to search the project's files. The index walks the open project and honours .gitignore."}
        </div>
      </div>
    );
  }

  return (
    <div className={`${POPUP} max-h-[260px] overflow-auto p-1`} role="listbox" aria-label="File completions">
      {results.map((result, index) => (
        <button
          key={result.path}
          role="option"
          aria-selected={index === selected}
          // `mousedown` rather than `click`: click fires after blur, which would
          // have already closed the picker.
          onMouseDown={(e) => {
            e.preventDefault();
            onAccept(result.path);
          }}
          // Every row is a candidate and one is always current, so the mark is the fill
          // and there is nothing left for a border to add.
          className="flex h-7 w-full min-w-0 items-center rounded-md px-2 text-left text-xs text-muted-foreground aria-selected:bg-accent aria-selected:text-foreground"
        >
          <Highlighted text={result.path} positions={result.positions} />
        </button>
      ))}
    </div>
  );
}

/**
 * A path with its matched characters emphasised.
 *
 * Showing *why* a result matched is what makes a fuzzy list trustworthy — without
 * it, a match five directories deep looks like a mistake.
 */
function Highlighted({ text, positions }: { text: string; positions: number[] }) {
  const marks = new Set(positions);
  const chars = [...text];

  // The basename is what the user is looking for, so it carries the ink colour
  // and the directory recedes.
  const lastSlash = text.lastIndexOf("/");

  return (
    <span className="min-w-0 overflow-hidden font-mono text-ellipsis whitespace-nowrap">
      {chars.map((char, index) => (
        <span
          key={index}
          className={
            marks.has(index)
              ? "font-semibold text-primary"
              : index > lastSlash
                ? "text-foreground"
                : "text-muted-foreground"
          }
        >
          {char}
        </span>
      ))}
    </span>
  );
}
