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
          setError(String(e));
          onCount(0);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, relativeTo, onCount]);

  // `.empty-row` rather than a padded `.meta` span: this picker is one row tall and
  // sits over a text field, so the surface rung's 26px inset would make the sentence
  // taller than the list it replaces. The inset is the rule's now, which is why the
  // surface no longer writes one.
  if (error) {
    return (
      <div className="overlay-surface">
        <div className="empty-row tone-amber" data-testid="path-complete-unread">
          Could not complete paths: {error}
        </div>
      </div>
    );
  }

  if (results.length === 0) {
    return (
      <div className="overlay-surface">
        <div className="empty-row" data-testid="path-complete-empty">
          {query
            ? `No file matches “${query}”. The index walks the open project and honours .gitignore.`
            : "Type to search the project's files. The index walks the open project and honours .gitignore."}
        </div>
      </div>
    );
  }

  return (
    <div
      className="overlay-surface"
      role="listbox"
      aria-label="File completions"
      style={{ maxHeight: 260, overflow: "auto" }}
    >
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
          // `.palette-row`, which is the geometry `base.css` argues for exactly this
          // control: a block of candidates under a query, walked with the eye while the
          // keyboard moves the selection, where every row is a candidate and one is
          // always current — so the mark is the fill and there is nothing left for a
          // border to add. This drew a fourth row geometry inline instead, a
          // `--tervin-raised` fill *and* a 2px accent border, which is the palette's
          // answer and the list's answer at the same time.
          className="palette-row"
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
    <span className="mono truncate" style={{ fontSize: "var(--text-meta)" }}>
      {chars.map((char, index) => (
        <span
          key={index}
          style={{
            color: marks.has(index)
              ? "var(--tervin-accent)"
              : index > lastSlash
                ? "var(--tervin-ink)"
                : "var(--tervin-muted)",
            fontWeight: marks.has(index) ? 600 : 400,
          }}
        >
          {char}
        </span>
      ))}
    </span>
  );
}
