/**
 * The file explorer.
 *
 * A lazy tree over the open project. Each directory is read only when it is expanded,
 * because a tree that eagerly walks a repository spends its first few seconds inside
 * `node_modules` and draws nothing — and the file index, which does walk broadly, exists
 * for search rather than browsing.
 *
 * ## What clicking does
 *
 * A file **inserts its path into the focused pane** rather than opening an editor.
 * Tervin is a terminal: the useful thing to do with a path is put it in a command you
 * are writing. Opening it in an external editor is one keystroke away and is the
 * editor's job, not the terminal's.
 *
 * That is still true of every file, including the ones Tervin can render. A markdown
 * file gains a second control, labelled, beside the row — never instead of the click,
 * because a row that inserted a path yesterday and opens a panel today is a row that
 * types nothing into the command somebody was in the middle of writing.
 *
 * ## What it deliberately does not do
 *
 * No auto-expanding to reveal the current file, no file watching. Both sound helpful
 * and both make the tree move underneath you while you are reading it — and a watcher
 * on a large repository is a permanent background cost for something you look at
 * occasionally.
 */

import { useCallback, useEffect, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { isMarkdownPath } from "./MarkdownView";
import { Shortcut } from "./Shortcut";
import { writeToPane } from "./TerminalPane";

interface Node {
  entry: api.DirEntry;
  depth: number;
}

export function FileExplorer() {
  const s = useWorkspace();
  const showHidden = s.appearance.explorerShowHidden;
  const showIgnored = s.appearance.explorerShowIgnored;
  // Where the focused pane is, and the project only when no pane has said.
  //
  // It was the project root alone, and the report that changed it is the one this
  // repository keeps making about itself: the surface said one thing while the shell an
  // inch to its left said another. A pane sitting in `~` with the tree still listing the
  // last project is a tree about somewhere the reader is not.
  //
  // Deliberately *not* the project root following the pane instead. `project_root_for`
  // in `state.rs` declines a cwd at or above `~` — `carries_no_intent` — because rooting
  // the *project* there means indexing the whole account, which is slow and on macOS
  // asks for Photos and Music access from a terminal. That refusal is about the
  // recursive walk and the confinement checks, and this is neither: the explorer lists
  // one directory on demand through `fsListDir`, so following the pane into `~` costs
  // one readdir of its immediate children and nothing is walked until somebody expands
  // it. The project root, and with it where a Thread may write, is untouched here.
  const activePaneCwd =
    s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId ?? null;
  const paneCwd = activePaneCwd ? (s.panes[activePaneCwd]?.cwd ?? null) : null;
  const root = paneCwd ?? s.environment?.project_root ?? null;

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  /** Children per directory, cached so collapsing and reopening is instant. */
  const [children, setChildren] = useState<Record<string, api.DirEntry[]>>({});
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(
    async (path: string | null, key: string) => {
      setLoading((prev) => new Set(prev).add(key));
      try {
        const entries = await api.fsListDir(path);
        setChildren((prev) => ({ ...prev, [key]: entries }));
      } catch (e) {
        // A directory that cannot be read is normal — permissions, or it just went
        // away. Reported once rather than retried in a loop.
        s.pushNotice(describeError(e));
        setChildren((prev) => ({ ...prev, [key]: [] }));
      } finally {
        setLoading((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // The root, and again whenever the project changes — which since spec 36 is any `cd`
  // in the focused pane that leaves the project, not only *Open a different project*.
  useEffect(() => {
    setExpanded(new Set());
    setChildren({});
    // The selection goes with them. It is an absolute path in the project that was open,
    // and a tree that came back still claiming a row is selected would be claiming it
    // about a file this panel is no longer showing.
    setSelected(null);
    // `root` rather than `null`. `null` means "the project root" to `fs_list_dir`, which
    // was the same directory until this panel started following the focused pane, and is
    // the whole of the bug if it is left: the header would name where the pane is while
    // the rows underneath listed somewhere else.
    void load(root, ROOT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  function toggle(entry: api.DirEntry) {
    if (!entry.is_dir) {
      // Insert the path rather than opening it: this is a terminal, and the useful
      // thing to do with a path is put it in the command being written.
      setSelected(entry.path);
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      if (tab?.activePaneId) writeToPane(tab.activePaneId, quoteForShell(entry.path));
      return;
    }
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(entry.path)) {
        next.delete(entry.path);
      } else {
        next.add(entry.path);
        if (!children[entry.path]) void load(entry.path, entry.path);
      }
      return next;
    });
  }

  // Flattened depth-first, which is what makes keyboard navigation and virtual
  // scrolling possible later without restructuring anything.
  const rows: Node[] = [];
  const walk = (key: string, depth: number) => {
    for (const entry of children[key] ?? []) {
      if (entry.hidden && !showHidden) continue;
      if (entry.ignored && !showIgnored) continue;
      rows.push({ entry, depth });
      if (entry.is_dir && expanded.has(entry.path)) {
        walk(entry.path, depth + 1);
      }
    }
  };
  walk(ROOT, 0);

  return (
    <div className="col" style={{ minHeight: 0, height: "100%", width: "100%" }}>
      <div className="panel-header">
        <span className="label">Files</span>
        {/* Named rather than left to the rows: the tree below is a listing of the open
            project, and which project that is now moves with the focused pane. */}
        <span className="meta truncate grow" data-testid="explorer-root" title={root ?? undefined}>
          {displayRoot(root, s.environment?.home ?? null)}
        </span>
        <button
          className="btn btn-xs btn-ghost"
          title={showHidden ? "Hide dot-files" : "Show dot-files"}
          onClick={() => s.setAppearance({ explorerShowHidden: !showHidden })}
        >
          {showHidden ? "Hide dotfiles" : "Dotfiles"}
        </button>
        <button
          className="btn btn-xs btn-ghost"
          title={showIgnored ? "Hide gitignored entries" : "Show gitignored entries"}
          onClick={() => s.setAppearance({ explorerShowIgnored: !showIgnored })}
        >
          {showIgnored ? "Hide ignored" : "Ignored"}
        </button>
        <button
          className="btn btn-xs btn-ghost"
          title="Re-read from disk"
          onClick={() => {
            setChildren({});
            setExpanded(new Set());
            void load(null, ROOT);
          }}
        >
          Refresh
        </button>
      </div>

      <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
        {loading.has(ROOT) && rows.length === 0 ? (
          <div className="meta" style={{ padding: "var(--sp-5) var(--sp-6)" }}>
            Reading…
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">
            Nothing here.{" "}
            {!showHidden && (
              <>
                This directory may hold only dot-files, and <strong>Dotfiles</strong>{" "}
                above lists them.{" "}
              </>
            )}
            {!showIgnored && (
              <>
                {/* "may be" rather than "are": outside a repository the host marks
                    nothing ignored, and this sentence shows exactly where an empty
                    non-repo directory would otherwise promise a reveal that cannot
                    happen. The dotfiles sentence beside it hedges the same way. */}
                Entries git ignores may be withheld, and <strong>Ignored</strong> above
                lists them.{" "}
              </>
            )}
            <Shortcut action="pane.new" otherwise="New pane in the command palette" />{" "}
            opens a shell to put something in it.
          </div>
        ) : (
          rows.map(({ entry, depth }) => (
            <div
              key={entry.path}
              role="treeitem"
              aria-expanded={entry.is_dir ? expanded.has(entry.path) : undefined}
              aria-selected={selected === entry.path}
              tabIndex={0}
              className="tree-row"
              onClick={() => toggle(entry)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  toggle(entry);
                }
              }}
              title={entry.symlink ? `${entry.path} (symlink)` : entry.path}
              style={{
                // Indent by depth, with the disclosure column reserved so names line up
                // whether or not a row has one.
                //
                // The root row starts at the panel inset less the 2px `.tree-row`
                // reserves on its left for the selection marker — a border sits outside
                // the padding box, so the subtraction is what puts a top-level name
                // under the `Files` label in the header rather than two pixels right of
                // it. Same arithmetic as `.block-line`.
                //
                // Each level in is `--sp-4` and not another panel inset. The indent is
                // the only thing carrying the hierarchy now that no rule runs under the
                // rows, and it has to survive a column the user has dragged narrow: at
                // 13px a step, six levels of a real repository spend 78px of a 220px
                // column on nothing. Ten is the smallest step at which the eye still
                // reads two adjacent depths as different.
                paddingLeft: `calc(var(--sp-6) - 2px + ${depth} * var(--sp-4))`,
                cursor: "pointer",
              }}
            >
              <span
                // The column is fixed rather than fitted so that a file's row and a
                // directory's row start their names at the same x. It stays 10px wide
                // now that the chevron fills it, which it did not when a fallback glyph
                // occupied half of it.
                style={{ width: 10, flex: "0 0 10px", display: "flex" }}
              >
                {entry.is_dir ? <Chevron open={expanded.has(entry.path)} /> : null}
              </span>
              <TreeMark isDir={entry.is_dir} open={expanded.has(entry.path)} />
              <span
                className="mono truncate grow"
                style={{
                  fontSize: "var(--text-meta)",
                  // Directories read first; files are the quieter half of a tree.
                  // An ignored entry is quieter than either, directory or not: it is
                  // on screen because it was asked for, and the ink says "git forgets
                  // this" without a badge saying it louder.
                  color: entry.ignored
                    ? "var(--tervin-muted)"
                    : entry.is_dir
                      ? "var(--tervin-ink)"
                      : "var(--tervin-ink-2)",
                  fontStyle: entry.symlink ? "italic" : undefined,
                }}
              >
                {entry.name}
              </span>
              {!entry.is_dir && isMarkdownPath(entry.path) && (
                // Labelled, because "Open" and "clicking the row" now do two
                // different things and neither should be guessed at.
                <button
                  className="btn btn-xs btn-ghost tree-row-action"
                  data-testid="explorer-open-document"
                  title={`Render ${entry.name} in a panel`}
                  onClick={(e) => {
                    // The row's own handler inserts the path; this control is
                    // instead of that, not as well as it.
                    e.stopPropagation();
                    setSelected(entry.path);
                    s.setMarkdownFile(entry.path);
                  }}
                  // And the same for the keyboard, which is the half that is easy to
                  // miss: Return on this button also fires a keydown that bubbles to
                  // the row, so without this it would open the document *and* type
                  // the path into the pane underneath.
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  Open
                </button>
              )}
              {loading.has(entry.path) && <span className="meta">…</span>}
            </div>
          ))
        )}
      </div>

      <div
        className="meta"
        style={{
          flex: "none",
          // The panel inset, so the sentence starts under the names above it.
          padding: "var(--sp-3) var(--sp-6)",
          borderTop: "1px solid var(--tervin-line)",
          textWrap: "pretty",
        }}
      >
        {/* Says what a click does, because "inserts the path" is not the guess most
            people would make. */}
        Clicking a file types its path into the focused pane. Open renders a markdown
        file here instead.
      </div>
    </div>
  );
}

/**
 * The file-type mark beside a name.
 *
 * Three shapes, monochrome, inline: an open folder, a closed folder, and a sheet. Drawn
 * from `currentColor` at 75% so the mark is quieter than the name it belongs to and an
 * ignored entry's mark fades with it, rather than becoming the loudest thing in a row
 * the tree is deliberately keeping quiet.
 *
 * **Why three and not thirty.** Warp draws a different icon per language, and the reason
 * this does not is that a mark per extension is a legend the reader has to learn before
 * it tells them anything — while the name two pixels to its right already says `.rs`.
 * What a name cannot say at a glance is whether a row opens, and that is the distinction
 * these carry. The disclosure triangle says the same thing only for a directory that has
 * something in it; an empty one shows no triangle at all, and it is exactly there that
 * the folder is the only mark that a row is a directory.
 *
 * Inline SVG rather than a font character, for the reason `.tree-mark` records: the
 * bundled faces do not carry these, and a fallback glyph's advance is the platform's to
 * change.
 */
/**
 * The disclosure chevron: pointing right when the directory is closed, down when it is
 * open.
 *
 * Inline SVG rather than ▸ and ▾, which is the same argument `.tree-mark` in `base.css`
 * already makes about the file-type mark one column to the right, and it applied here
 * the whole time. Neither bundled face carries these two characters, so both fell
 * through to the system face and measured 5.05px inside a reserved 10px column — half
 * the box empty, at a weight and a shape the platform is free to change. Drawn instead
 * it fills the column it was given, takes its stroke from the same 16-unit grid as the
 * folder beside it, and cannot rewidth on somebody else's machine.
 *
 * A heavier stroke than `TreeMark`'s 1.25: this is a third of the area at the same
 * scale, and at 1.25 it reads as a hairline rather than as a control you can press.
 */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className="tree-chevron"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      // Decorative, for the reason `TreeMark` gives: `role="treeitem"` and
      // `aria-expanded` on the row above already say whether it opens and whether it is
      // open, and a second announcement per row is noise in a tree being walked.
      aria-hidden="true"
      focusable="false"
    >
      <path d={open ? "M4 6.5 8 10.5 12 6.5" : "M6.5 4 10.5 8 6.5 12"} />
    </svg>
  );
}

function TreeMark({ isDir, open }: { isDir: boolean; open: boolean }) {
  // 13px box, 1.25px strokes, drawn on a 16-unit grid and scaled — the same weight as
  // the hairlines around it, so the marks sit in the panel rather than on top of it.
  const path = isDir
    ? open
      ? "M2 12.5V4.5a1 1 0 0 1 1-1h3l1.5 2H13a1 1 0 0 1 1 1v1M2 12.5l1.8-4.2a1 1 0 0 1 .92-.6h9.4a.6.6 0 0 1 .55.85L13 12.5a1 1 0 0 1-.9.6H3a1 1 0 0 1-1-1Z"
      : "M2 12.2V4.8a1 1 0 0 1 1-1h3.2l1.5 2h5.3a1 1 0 0 1 1 1v5.4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
    : "M4 2.5h5L12.5 6v7.5a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1ZM9 2.5V6h3.5";

  return (
    <svg
      className="tree-mark"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      // Decorative: the row's own name is the accessible label, and `role="treeitem"`
      // above already says whether it expands. A second announcement of "folder" on
      // every row is noise in a screen reader walking a tree.
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} />
    </svg>
  );
}

/**
 * Key for the project root's children. Not a path, so it cannot collide with one.
 *
 * Written as an escape rather than a literal 0x00 byte: a raw NUL anywhere in a
 * source file makes the whole file binary to git and grep, so `git diff` renders it
 * as "Binary files differ" and every grep-shaped scan skips it without saying so.
 */
const ROOT = "\u0000root";

/**
 * What to call the directory the tree is listing.
 *
 * A basename everywhere except the home directory, which basenames to the account name —
 * "quintinbotes" reads as a folder somebody made rather than as the place `cd` with no
 * argument goes. `~` is what the prompt two inches to the left calls it, and the full
 * path is in the header's `title` either way.
 */
function displayRoot(root: string | null, home: string | null): string {
  if (!root) return "No directory";
  if (home && root === home) return "~";
  return basename(root);
}

function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Quote a path for a shell if it needs it.
 *
 * A path with a space in it, pasted raw, silently becomes two arguments — and the
 * command fails in a way that looks like the file is missing.
 */
export function quoteForShell(path: string): string {
  if (/^[A-Za-z0-9_./~@%+:,-]+$/.test(path)) return path;
  // Single quotes protect everything except a single quote, which is escaped by
  // closing, emitting an escaped quote, and reopening.
  return `'${path.replace(/'/g, "'\\''")}'`;
}
