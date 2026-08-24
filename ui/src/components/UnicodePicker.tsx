/**
 * A character, found by name, typed into the pane.
 *
 * The gap this closes is the one every terminal user hits mid-command: the commit
 * message needs an em dash, the diagram needs a box corner, and the routes there are a
 * web search or macOS's character viewer — which inserts into the focused field, is
 * organised for browsing rather than for "the name is 'rightwards arrow'", and cannot
 * be driven from the keymap. This is the picker idiom over a curated table instead:
 * `lib/unicode-table.ts` is the list and the argument for what is in it.
 *
 * ## It types rather than runs
 *
 * The same rule as the paste-history, directory, history and saved-command pickers, and
 * here it is almost free to state: the payload is one visible character. It still goes
 * through `writeToPane` — the pickers' single door — and nothing appends a carriage
 * return, so the character lands at the cursor as if typed, on a command line the user
 * is still editing.
 *
 * ## What Enter inserts is what the row shows
 *
 * Every entry in the table is a visible character. There is deliberately no route to an
 * invisible one from here — a zero-width space "inserted at the cursor" is a claim
 * nobody can check against the screen, which is the same reason `parseSendText` refuses
 * bytes a binding's label cannot show.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { characterOf, codepointLabel, searchUnicode } from "../lib/unicode-table";
import { useWorkspace } from "../lib/store";
import { Shortcut } from "./Shortcut";
import { writeToPane } from "./TerminalPane";

export function UnicodePicker() {
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = () => s.setUnicodePicker(false);
  const hits = useMemo(() => searchUnicode(query), [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function accept(entry: (typeof hits)[number]) {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    const paneId = tab?.activePaneId;
    if (!paneId || !writeToPane(paneId, characterOf(entry))) {
      s.pushNotice("There is no pane to type into.");
      return;
    }
    close();
  }

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Insert a character"
      onClick={close}
      style={{ display: "grid", placeItems: "start center", paddingTop: "12vh", zIndex: 160 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface col"
        style={{ width: "min(640px, 94vw)", maxHeight: "72vh" }}
      >
        <input
          ref={inputRef}
          data-testid="unicode-picker-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={(e) => {
            // Escape is deliberately absent: `overlay.close` answers it on `window` in
            // capture and consumes it, so a branch here could never run.
            if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
              e.preventDefault();
              setSelected((i) => Math.min(i + 1, Math.max(0, hits.length - 1)));
            } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
              e.preventDefault();
              setSelected((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const hit = hits[selected];
              if (hit !== undefined) accept(hit);
            }
          }}
          placeholder="Search by name — arrow, dash, lambda — or paste a character"
          aria-label="Search characters"
          spellCheck={false}
          style={{
            border: "none",
            borderBottom: "1px solid var(--tervin-line)",
            borderRadius: 0,
            padding: "var(--sp-3)",
            fontSize: "var(--text-body)",
            background: "transparent",
          }}
        />

        <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
          {hits.length === 0 ? (
            <div className="empty" data-testid="unicode-picker-empty">
              No character here is named “{query}”. The table is a curated few hundred —
              the system character viewer (⌃⌘Space) has every character there is.
            </div>
          ) : (
            hits.map((entry, i) => (
              <div
                key={entry.codepoint}
                data-testid="unicode-picker-result"
                className="block-row"
                role="button"
                tabIndex={-1}
                aria-selected={i === selected}
                onMouseEnter={() => setSelected(i)}
                onClick={() => accept(entry)}
                style={{
                  cursor: "pointer",
                  background: i === selected ? "var(--tervin-hover)" : undefined,
                  borderLeft:
                    i === selected ? "2px solid var(--tervin-accent)" : "2px solid transparent",
                }}
              >
                <div
                  className="row"
                  style={{ padding: "6px 12px", gap: "var(--sp-2)", alignItems: "baseline" }}
                >
                  {/* The character in `.mono` — the user's terminal face, which is the
                      face it will actually land in — inside a fixed slot so a wide
                      glyph's advance cannot move the names beside it out of column. */}
                  <span
                    className="mono"
                    aria-hidden="true"
                    style={{ display: "inline-block", width: "2ch", textAlign: "center" }}
                  >
                    {characterOf(entry)}
                  </span>
                  <span className="truncate grow">{entry.name}</span>
                  <span className="meta">{entry.group}</span>
                  <span className="meta tabular">{codepointLabel(entry)}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-2) var(--sp-3)",
            borderTop: "1px solid var(--tervin-line)",
            gap: "var(--sp-2)",
          }}
        >
          <span className="meta grow">
            Enter types it into the pane; it does not run. The character lands at the
            cursor, as typed.
          </span>
          <span className="meta">
            <Shortcut action="overlay.close" otherwise="Close below" />
          </span>
          <button className="btn btn-xs" data-testid="unicode-picker-close" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
