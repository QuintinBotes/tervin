/**
 * Jump to a directory you have actually been in.
 *
 * `cd` is the most-typed command in a terminal and the one with the least help. Shell
 * completion can only offer what is *below* where you already are, so getting from
 * `~/Projects/tervin/ui/src` to a sibling repository means typing the whole path or
 * installing `z`. This is that, built in and without a shell plugin.
 *
 * ## Ranking
 *
 * Two signals combined, not chosen between: how well the path matches what was typed,
 * and frecency — visits discounted by age. Matching alone puts a directory visited once
 * above the one you live in; frecency alone ignores what you typed. So an empty box shows
 * "where I usually am" and a typed one shows "the thing I mean".
 *
 * ## It types the path with no Return
 *
 * Accepting a directory writes `cd <path>` into the pane and leaves the newline to the
 * user. Running a command in someone's shell because they pressed Enter in a picker is a
 * different and more surprising thing than filling it in for them — and if the directory
 * is wrong, an unsent line is trivially fixed.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useKeymap, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Shortcut } from "./Shortcut";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";

/** Shell-quote a path, for the same reason the file explorer does. */
function quoteForShell(path: string): string {
  // A path with no surprises is left bare so the typed line stays readable; anything
  // else is single-quoted, with embedded quotes closed and reopened.
  if (/^[A-Za-z0-9._\-/~]+$/.test(path)) return path;
  return `'${path.replace(/'/g, `'\\''`)}'`;
}

/** "3d", "2h", "now" — enough to judge whether a directory is still current. */
function formatAge(hours: number): string {
  if (hours < 1) return "now";
  if (hours < 24) return `${Math.floor(hours)}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  return `${Math.floor(days / 30)}mo`;
}

export function DirectoryJump() {
  const s = useWorkspace();
  /**
   * The chord in the header, read from the keymap rather than written here.
   *
   * Null when the user unbound it, and then the slot is simply empty: a picker that
   * printed ⌘J to somebody who had moved it would be the printed instruction to press
   * the wrong key that `Shortcut` exists to prevent, one control smaller.
   */
  const chord = useKeymap().keysFor("directory.jump");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<api.DirSuggestion[]>([]);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = useCallback(() => s.setDirectoryJump(false), [s]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Debounced, and the selection resets on every new result set — leaving it where it
  // was would mean the highlighted row silently becomes a different directory.
  useEffect(() => {
    const handle = setTimeout(() => {
      api
        .recentDirectories(query.trim(), 40)
        .then((rows) => {
          setHits(rows);
          setSelected(0);
        })
        .catch((e) => s.pushNotice(describeError(e)));
    }, 90);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  function accept(hit: api.DirSuggestion) {
    if (hit.missing) {
      // Offered rather than done silently: the row is the only place the user learns the
      // directory is gone, so removing it under them would look like a lost result.
      void api
        .forgetDirectory(hit.path)
        .then(() => setHits((rows) => rows.filter((r) => r.path !== hit.path)))
        .catch((e) => s.pushNotice(describeError(e)));
      return;
    }

    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    const paneId = tab?.activePaneId;
    if (!paneId) {
      s.pushNotice("There is no pane to change the directory of.");
      return;
    }
    // Typed with no Return. The newline is the user's to send. Open over a refusal, so the
    // picker never closes as though it had typed a `cd` it did not.
    const wrote = writeToPane(paneId, `cd ${quoteForShell(hit.path)}`);
    if (wrote !== "written") {
      s.pushNotice(paneWriteRefusal(wrote, t("app.notice.noShellForText")));
      return;
    }
    // This opens over any surface, and a line nobody can see cannot be read before Return.
    s.setSurface("terminal");
    close();
  }

  function onKeyDown(e: React.KeyboardEvent) {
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
  }

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Jump to a directory"
      onClick={close}
      style={{ display: "grid", placeItems: "start center", paddingTop: "12vh", zIndex: 160 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface col"
        style={{ width: "min(600px, 92vw)", maxHeight: "70vh" }}
      >
        {/*
          The redesign's overlay header, with `cd` where the palette draws `❯`. It is the
          glyph the sheet's whole argument rests on: what a row here writes is a `cd`
          line, not a directory change, so the command is on screen before the first row.
          Mono and in the accent because it is a command word rather than an ornament,
          and not `aria-hidden` for the same reason — a screen-reader user meets the same
          two letters everyone else does.
        */}
        <div
          className="row"
          style={{
            flex: "none",
            gap: "var(--sp-4)",
            padding: "0 var(--sp-4)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          <span
            className="mono"
            style={{
              flex: "none",
              color: "var(--tervin-accent)",
              fontSize: "var(--text-control)",
            }}
          >
            cd
          </span>
          <input
            ref={inputRef}
            data-testid="directory-jump-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Every directory a pane has sat in"
            aria-label="Directory query"
            spellCheck={false}
            className="grow mono"
            style={{
              border: "none",
              borderRadius: 0,
              padding: "var(--sp-4) 0",
              minWidth: 0,
              fontSize: "var(--text-title)",
              background: "transparent",
            }}
          />
          {chord && (
            <span
              className="mono"
              style={{ flex: "none", color: "var(--tervin-dim)", fontSize: "var(--text-chip)" }}
            >
              {chord}
            </span>
          )}
        </div>

        <div className="grow" style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-2)" }}>
          {hits.length === 0 ? (
            <div className="empty">
              {query ? (
                `No directory you have visited matches “${query}”.`
              ) : (
                // The honest empty state: this fills up by using the terminal, and
                // saying so beats an empty box that looks broken on a fresh install.
                // The offer is the way back to the pane rather than ⌘T, which resolves
                // from inside an overlay and would open a shell behind this picker.
                <>
                  Directories appear here as you cd into them.{" "}
                  <Shortcut action="overlay.close" otherwise="Close below" /> returns to
                  the pane.
                </>
              )}
            </div>
          ) : (
            hits.map((hit, i) => (
              // `.palette-row`, which is the redesign's shape for every picker row: the
              // fill alone marks the selection, with no rule between rows and no 2px
              // accent border. The border went because a picker is read as a *block* of
              // candidates with the eye walking down it — the argument is written at the
              // rule in `base.css` — and it is the same control here as in the palette.
              <div
                key={hit.path}
                data-testid="directory-jump-result"
                className="palette-row"
                role="button"
                tabIndex={-1}
                aria-selected={i === selected}
                onMouseEnter={() => setSelected(i)}
                onClick={() => accept(hit)}
                style={{ cursor: "pointer", alignItems: "baseline" }}
              >
                {/* The whole path, mono, because that is what the row writes at the
                    prompt. The directory's own name used to lead and the path followed it
                    in meta, which drew the last segment twice; one string is what the
                    line will say. */}
                <span
                  className="truncate grow mono"
                  title={hit.path}
                  style={{
                    fontSize: "var(--text-control)",
                    color: hit.missing ? "var(--tervin-muted)" : "var(--tervin-ink)",
                    textDecoration: hit.missing ? "line-through" : undefined,
                  }}
                >
                  {hit.path}
                </span>
                {hit.missing ? (
                  // Stated, not hidden. A directory that has been deleted is exactly
                  // what someone needs to know before wondering why `cd` failed.
                  <span className="chip" title="This directory no longer exists">
                    gone: click to forget
                  </span>
                ) : (
                  // One string rather than the two columns this drew, which is the
                  // redesign's row: the two numbers are read together — "often, and
                  // recently" is the ranking — and the interpunct is how the rest of the
                  // product joins a pair of facts about one thing. Plural written out
                  // because "1 visits" is the kind of thing a reader stops on.
                  <span className="meta tabular" style={{ flex: "none" }}>
                    {hit.visits} visit{hit.visits === 1 ? "" : "s"} · {formatAge(hit.age_hours)}
                  </span>
                )}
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
          {/* The redesign's footer sentence, with the ranking in front of it — a reader
              who cannot see why a directory is third needs that before they need the rule
              about Return.

              Both halves of the contract, and the second is not redundancy. "Leaves the
              Return to you" is the redesign's wording and it is the better half to read;
              "No Return is sent with it; your shell's key bindings apply" is the clause
              `design/wording.test.ts` requires of every surface that types into a shell,
              and it is the limited one on purpose: the text is typed as if by hand, so a
              person's own binding of a printable key still acts on it (pane-and-file-writes
              review round 4). */}
          <span className="meta grow" style={{ textWrap: "pretty" }}>
            Ranked by how often you go there and how recently, then by what you typed.
            Fills in <code>cd</code> and leaves the Return to you. No Return is sent with
            it; your shell&rsquo;s key bindings apply.
          </span>
          <button className="btn btn-xs" data-testid="directory-jump-close" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
