/**
 * Every command you have run, searchable.
 *
 * A shell's own `Ctrl-R` searches one shell's history: one machine, one session's ancestry,
 * and no idea whether the command worked. Tervin already records every command with its
 * exit status, directory and project, so it can answer the question people actually have,
 * which is "that command I ran last week in the other repo".
 *
 * ## It says when a command failed last time
 *
 * The one piece of information a shell cannot give you, and the one most worth having
 * before pressing Enter on something from a week ago.
 *
 * ## It types the line with no Return
 *
 * Same rule as the directory and saved-command pickers. Reusing a command from history is
 * exactly when you want to glance at it first: it may reference a branch that no longer
 * exists or a file that has moved.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { Shortcut } from "./Shortcut";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";

/** "3d", "2h", "now" — enough to judge whether a command is still current. */
function formatAge(hours: number): string {
  if (hours < 1) return "now";
  if (hours < 24) return `${Math.floor(hours)}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  return `${Math.floor(days / 30)}mo`;
}

export function CommandHistory() {
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<api.CommandSuggestion[]>([]);
  const [selected, setSelected] = useState(0);
  const [thisProject, setThisProject] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = useCallback(() => s.setCommandHistory(false), [s]);
  // Derived from the project root's last component, which is what the backend stamps on a
  // Block. There is no separate project field to read.
  const root = s.environment?.project_root ?? "";
  const project = root.split("/").filter(Boolean).pop() ?? null;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      api
        .commandHistory(query.trim(), thisProject ? project : null, 60)
        .then((rows) => {
          setHits(rows);
          setSelected(0);
        })
        .catch((e) => s.pushNotice(describeError(e)));
    }, 90);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, thisProject, project]);

  function accept(hit: api.CommandSuggestion) {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    const paneId = tab?.activePaneId;
    // Typed with no Return. A command from last week may name a branch that is gone.
    //
    // Both refusals, and the picker stays open for either: a picker that closed over a
    // write that never landed would look exactly like one that had typed the command,
    // and the prompt behind it would be the only place that said otherwise.
    const wrote = paneId ? writeToPane(paneId, hit.command) : null;
    if (wrote !== "written") {
      s.pushNotice(
        wrote === null
          ? "There is no pane to send a command to."
          : paneWriteRefusal(
              wrote,
              "The focused pane has no shell this window can reach, so nothing was typed.",
            ),
      );
      return;
    }
    // This opens over any surface, and a line nobody can see cannot be read before Return.
    s.setSurface("terminal");
    close();
  }

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Command history"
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
          data-testid="command-history-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
              e.preventDefault();
              setSelected((i) => Math.min(i + 1, Math.max(0, hits.length - 1)));
            } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
              e.preventDefault();
              setSelected((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const hit = hits[selected];
              if (hit) accept(hit);
            } else if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
          }}
          placeholder="Search every command you have run"
          aria-label="Search command history"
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
            <div className="empty">
              {query ? (
                // The query goes to the backend as `commandHistory(query, thisProject ?
                // project : null, 60)`, so with the filter on the miss is about one
                // project and not about everything you have ever run — which is the
                // command this surface exists to find. The control that widens it is the
                // toggle in the footer, named here so the way out is on screen.
                //
                // `project` is in the condition and not only in the sentence, because it
                // is in the query: a root with no last component sends `null` and no
                // filter is applied, so the narrow sentence would name a project that is
                // not one and a button the footer's own `{project && …}` did not draw.
                // The branch follows what was actually asked for, not what the toggle says.
                thisProject && project ? (
                  `No command you ran in ${project} matches “${query}”. ` +
                  `Switch off “${project} only” below to search every project.`
                ) : (
                  `No command you have run matches “${query}”.`
                )
              ) : (
                // The offer is the way back to the pane rather than a way to open one.
                // ⌘T resolves from here — `Keymap.resolve` falls back to the `global`
                // bindings inside an overlay — but it would put a shell *behind* this
                // picker, which is a chord that appears to do nothing. This list fills
                // up by running commands, and the pane is where that happens.
                <>
                  Commands appear here as you run them, across every pane and project.{" "}
                  <Shortcut action="overlay.close" otherwise="Close below" /> returns to
                  the pane.
                </>
              )}
            </div>
          ) : (
            hits.map((hit, i) => (
              <div
                key={hit.command}
                data-testid="command-history-result"
                className="block-row"
                role="button"
                tabIndex={-1}
                aria-selected={i === selected}
                onMouseEnter={() => setSelected(i)}
                onClick={() => accept(hit)}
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
                  <span className="mono truncate grow" title={hit.command}>
                    {hit.command}
                  </span>
                  {hit.failed_last_time && (
                    // The thing a shell cannot tell you, and the thing most worth knowing
                    // before pressing Enter on something from a week ago.
                    <span className="chip tone-amber" title="This failed the last time you ran it">
                      failed last time
                    </span>
                  )}
                  <span className="meta tabular" title={`${hit.uses} runs`}>
                    ×{hit.uses}
                  </span>
                  <span className="meta tabular" style={{ width: 40, textAlign: "right" }}>
                    {formatAge(hit.age_hours)}
                  </span>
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
            Enter fills the prompt with the command as typed text. No Return is sent with
            it; your shell&rsquo;s key bindings apply.
          </span>
          {project && (
            <button
              className="btn btn-xs"
              aria-pressed={thisProject}
              onClick={() => setThisProject((v) => !v)}
              title={`Only commands run in ${project}`}
              style={{
                borderColor: thisProject ? "var(--tervin-accent)" : undefined,
                color: thisProject ? "var(--tervin-accent)" : undefined,
              }}
            >
              {project} only
            </button>
          )}
          <button className="btn btn-xs" data-testid="command-history-close" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
