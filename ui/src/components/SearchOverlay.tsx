/**
 * Find in terminal.
 *
 * Sits over the pane rather than in a separate view, because searching is
 * something you do *while* reading output — pushing the terminal aside to search
 * it defeats the purpose.
 *
 * Searching is incremental. Every keystroke re-runs the search from the top, so
 * results track what has been typed, and an in-progress regular expression such
 * as `[` is treated as "no match yet" rather than as an error: the user is
 * mid-thought, not mistaken.
 */

import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "../lib/store";
import { clearSearch, searchInPane, type SearchOptions } from "./TerminalPane";

export function SearchOverlay({ paneId }: { paneId: string | null }) {
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<SearchOptions>({
    regex: false,
    caseSensitive: false,
    wholeWord: false,
  });
  const [found, setFound] = useState<boolean | null>(null);
  const [regexError, setRegexError] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Incremental: search as the query changes, without moving focus.
  useEffect(() => {
    if (!paneId) return;
    if (!query) {
      clearSearch(paneId);
      setFound(null);
      setRegexError(false);
      return;
    }

    if (options.regex) {
      try {
        new RegExp(query);
        setRegexError(false);
      } catch {
        // Mid-typing, not a failure. Nothing is searched and nothing is shouted.
        setRegexError(true);
        setFound(null);
        return;
      }
    }

    setFound(searchInPane(paneId, query, true, options));
  }, [paneId, query, options]);

  // Leave no highlights behind when the overlay closes.
  useEffect(() => {
    return () => {
      if (paneId) clearSearch(paneId);
    };
  }, [paneId]);

  function step(forward: boolean) {
    if (!paneId || !query) return;
    setFound(searchInPane(paneId, query, forward, options));
  }

  function close() {
    if (paneId) clearSearch(paneId);
    s.setSearch(false);
  }

  // The label is a typographic mark — `Aa`, `ab|`, `.*` — which is the right thing to
  // draw in a 22px bar and the wrong thing to announce. `.*` in particular contains no
  // letter or digit at all, so a screen reader reads it as the names of two punctuation
  // characters. The title is already the words, so the name is the title.
  const toggle = (key: keyof SearchOptions, label: string, title: string) => (
    <button
      key={key}
      className="btn btn-xs"
      aria-pressed={options[key] ?? false}
      aria-label={title}
      title={title}
      onClick={() => setOptions((o) => ({ ...o, [key]: !o[key] }))}
      style={{
        borderColor: options[key] ? "var(--tervin-accent)" : "var(--tervin-line)",
        color: options[key] ? "var(--tervin-accent)" : "var(--tervin-muted)",
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      role="search"
      className="overlay-surface row"
      style={{
        position: "absolute",
        top: "var(--sp-3)",
        right: "var(--sp-3)",
        zIndex: 60,
        padding: "var(--sp-2) var(--sp-3)",
        gap: "var(--sp-2)",
        width: "min(520px, calc(100% - 24px))",
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        } else if (e.key === "Enter") {
          e.preventDefault();
          step(!e.shiftKey);
        }
      }}
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={options.regex ? "Regular expression" : "Find in scrollback"}
        aria-label="Find in terminal"
        className="mono grow"
        style={{
          border: "none",
          background: "transparent",
          padding: "0 var(--sp-1)",
          // Red only for a genuine miss, never while a regex is half-typed.
          color:
            found === false && !regexError ? "var(--tervin-red)" : "var(--tervin-ink)",
        }}
      />

      {/* `match` only on a real answer. `found` starts null and the effect above returns
          without searching when there is no pane, so the last arm used to read `match`
          over a pane nothing had looked at — an absence reported as a result. Null is
          now its own arm and says nothing, and a missing pane says which of the two it
          is. And search here is incremental with focus never leaving the input, so the
          result of what was just typed is only ever painted: `role="status"` is what
          gets it announced. */}
      <span
        className="meta tabular"
        role="status"
        aria-live="polite"
        style={{ minWidth: 62, textAlign: "right" }}
      >
        {paneId === null
          ? "no pane"
          : regexError
            ? "…"
            : query === ""
              ? ""
              : found === null
                ? ""
                : found
                  ? "match"
                  : "no match"}
      </span>

      {toggle("caseSensitive", "Aa", "Match case")}
      {toggle("wholeWord", "ab|", "Whole word")}
      {toggle("regex", ".*", "Regular expression")}

      <span style={{ width: 1, height: 18, background: "var(--tervin-line)" }} />

      {/* Written out rather than read from the keymap, which is the exception to that
          rule and not an oversight: `search.next` and `search.prev` are bound in the
          table and dispatched by nothing — `ACTION_STATUS` says so — and stepping
          through matches exists only here, on Enter and ⇧Enter. A `keysFor` lookup
          would print ⌘G and ⇧⌘G, which do nothing at all. */}
      {/* Named as well as drawn. A button whose whole content is `↑` computes an
          accessible name of "↑" — content wins over `title` in the name algorithm — so
          these three announced as the arrows' and the cross's own dictionary entries
          and identified nothing. The chord stays in the tooltip and out of the name:
          a name is what a control is called, and ⇧⏎ is how it is reached. */}
      <button
        className="btn btn-xs"
        onClick={() => step(false)}
        aria-label="Previous match"
        title="Previous (⇧⏎)"
      >
        ↑
      </button>
      <button
        className="btn btn-xs"
        onClick={() => step(true)}
        aria-label="Next match"
        title="Next (⏎)"
      >
        ↓
      </button>
      <button
        className="btn btn-xs"
        onClick={close}
        aria-label="Close find in terminal"
        title="Close (Esc)"
      >
        ✕
      </button>
    </div>
  );
}
