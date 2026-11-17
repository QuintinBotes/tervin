/**
 * What was copied or pasted through Tervin, put back into a pane.
 *
 * From iTerm2, and narrower than iTerm2's by necessity rather than by choice: this is not
 * the system pasteboard's history. macOS keeps none for an application to read, and every
 * clipboard manager that appears to have one is polling the pasteboard in the background
 * and keeping a copy of whatever it finds — including what you copied out of a password
 * manager. Tervin does not do that, so this holds exactly what crossed this application.
 * `lib/pasteboard.ts` is the list and the argument; the footer here says the same thing
 * to the person reading the rows.
 *
 * ## It pastes the entry with no Return
 *
 * The same rule as the directory, history and saved-command pickers, and the one this
 * list needs most: an entry is arbitrary text somebody copied, quite possibly a fragment
 * of a log or half a command, and the recall is exactly when you want to look at it
 * before pressing Return. So an entry is held to `writeToPane`'s test of the text before
 * it is pasted: one holding a line break or another control character is refused with
 * the same sentence, and the picker stays open.
 *
 * ## It says when it is holding nothing, and why
 *
 * There are two ways to be empty — nothing copied yet, and the setting switched off — and
 * a picker that drew the same blank list for both would be a control that appears broken
 * in the case where it is working as asked.
 */

import { useEffect, useRef, useState } from "react";
import { PASTE_HISTORY_CAP, clear, entries, summarise } from "../lib/pasteboard";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Shortcut } from "./Shortcut";
import { paneTextRefusal, paneWriteRefusal, pasteIntoPane } from "./TerminalPane";

export function PasteHistory() {
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  /**
   * The list as it was when the overlay opened.
   *
   * A snapshot rather than a subscription, and nothing is lost by it: the only things
   * that record an entry are a paste into a pane and a copy out of one, and this overlay
   * holds the keyboard and covers the panes for as long as it is up. The Clear button
   * below writes this state itself, which is the one change that can happen while it is
   * open.
   */
  const [rows, setRows] = useState<string[]>(() => entries());
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const keeping = s.appearance.pasteHistory;
  const close = () => s.setPasteHistory(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    // The one way the snapshot above can go stale: ⌘, opens Settings over this picker,
    // and its switch empties the ring. Rows left drawn from the snapshot would offer text
    // that no longer exists anywhere — and Enter would paste it, which is the switch not
    // having done what it said.
    if (!keeping) setRows([]);
  }, [keeping]);

  const needle = query.trim().toLowerCase();
  const hits = needle ? rows.filter((text) => text.toLowerCase().includes(needle)) : rows;

  function accept(text: string) {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    const paneId = tab?.activePaneId;
    if (!paneId) {
      s.pushNotice("There is no pane to paste into.");
      return;
    }
    // One trailing newline goes, and only that one. An entry recorded from a paste that
    // was meant to run ends in one, and `summarise` already counts it as no line at all,
    // so the row and the recall agree about what the entry is. Nothing else is trimmed —
    // the text is somebody's, whitespace included.
    const entry = text.endsWith("\n") ? text.slice(0, -1) : text;
    // Then the rule every picker is held to, before anything reaches the pane. A paste's
    // own gate counts `\n` and nothing else, so `…\r` with bracketed paste off was one line
    // to it and a Return to the shell (pane-writes review round 1, finding 1). An entry of
    // several lines is refused here too, which is the footer's sentence kept: the
    // confirmation ⌘V offers is for a paste somebody is making now, not for one recalled.
    const refused = paneTextRefusal(entry);
    if (refused !== null) {
      s.pushNotice(paneWriteRefusal(refused, t("app.notice.noShellForText")));
      return;
    }
    // Pasted rather than written, for what remains: `pasteIntoPane` frames the line the
    // way the pane's own program asked for and puts the same length confirmation in front
    // of it that ⌘V would, and reaches the panes a broadcast covers the way a paste does.
    // A pane whose shell this window cannot reach, its supervisor lost, is a failed
    // delivery and is said as one, with the picker and the surface left where they were.
    const pasted = pasteIntoPane(paneId, entry);
    if (pasted === "no-pane") {
      s.pushNotice("There is no pane to paste into.");
      return;
    }
    if (pasted === "noShell") {
      s.pushNotice(paneWriteRefusal(pasted, t("app.notice.noShellForText")));
      return;
    }
    // This opens over any surface. Shown whether the text landed or the pane is asking
    // about it, because the confirmation is drawn in the pane and the line is read there.
    s.setSurface("terminal");
    close();
  }

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Paste history"
      onClick={close}
      style={{ display: "grid", placeItems: "start center", paddingTop: "12vh", zIndex: 160 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface col"
        style={{ width: "min(760px, 94vw)", maxHeight: "72vh" }}
      >
        <input
          ref={inputRef}
          data-testid="paste-history-input"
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
          placeholder="Search what you copied or pasted here"
          aria-label="Search paste history"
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
            <div className="empty" data-testid="paste-history-empty">
              {!keeping ? (
                <>
                  Paste history is switched off in Settings, so nothing is being kept.{" "}
                  <Shortcut action="settings.open" otherwise="Settings in the top bar" />{" "}
                  opens the setting that switches it back on.
                </>
              ) : query ? (
                `Nothing you copied or pasted here matches “${query}”.`
              ) : (
                <>
                  What you copy or paste inside Tervin appears here. Anything copied in
                  another application does not: Tervin cannot read the system clipboard,
                  and does not watch it.{" "}
                  <Shortcut action="overlay.close" otherwise="Close below" /> returns to
                  the pane.
                </>
              )}
            </div>
          ) : (
            hits.map((text, i) => {
              const { preview, detail } = summarise(text);
              return (
                <div
                  key={text}
                  data-testid="paste-history-result"
                  className="block-row"
                  role="button"
                  tabIndex={-1}
                  aria-selected={i === selected}
                  onMouseEnter={() => setSelected(i)}
                  onClick={() => accept(text)}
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
                    {/* One line, whatever was copied. A row that grew to the height of the
                        entry would let one paste fill the picker, and the size beside it is
                        what says there is more than this. */}
                    <span className="mono truncate grow" title={preview}>
                      {preview}
                    </span>
                    <span className="meta tabular">{detail}</span>
                  </div>
                </div>
              );
            })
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
            Enter pastes it at the pane&rsquo;s prompt as ⌘V would. No Return is sent
            with it. Held in memory only, at most{" "}
            {PASTE_HISTORY_CAP} entries, and gone when Tervin quits.
          </span>
          {/* The control for the reason the cap is 25: you have just pasted a password
              into `ssh` and would rather it were not sitting in a list. Quitting does
              this too, and waiting for that is not an answer.

              Absent rather than disabled when there is nothing held. A greyed-out button
              beside an empty list is the silent disabled control `docs/DESIGN.md` rejects,
              and the empty state above has already said why the list is empty. */}
          {rows.length > 0 && (
            <button
              className="btn btn-xs"
              data-testid="paste-history-clear"
              title="Forget every entry, now rather than at quit"
              onClick={() => {
                clear();
                setRows([]);
              }}
            >
              Clear
            </button>
          )}
          <button className="btn btn-xs" data-testid="paste-history-close" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
