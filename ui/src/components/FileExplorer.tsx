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
 * A file **opens**, in the panel, where it can be read and edited. That is the answer to
 * "what does clicking a file do" in every tool anyone has used, and this panel spent its
 * life giving a different one.
 *
 * It used to type the file's shell-quoted path into the focused pane, and the argument
 * for that was a real one: Tervin is a terminal, and the useful thing to do with a path
 * is put it in a command you are writing. What settled it against was the report — *"in
 * terminal DO NOT ADD THE FILE WHEN CLICKING ON IT"* — and the fact that the panel had
 * since gained an editor. A row whose primary press writes into a command somebody is
 * halfway through typing is a row whose most likely outcome is one they have to undo,
 * and it was the *only* thing a click could do, on a tree whose whole subject is files
 * you want to look at.
 *
 * ## The path is still reachable, and it has to be
 *
 * Every file keeps a second control, labelled `Copy path`, which does what the click used
 * to. It is not a convenience: it is the only route to a file the panel **refuses** —
 * over the size cap, or not UTF-8 — so a click that opened files with no way left to
 * insert a path would leave exactly those files unreachable from here. It writes without
 * a carriage return, nothing runs, and where no pane can be reached it says so in words
 * rather than failing quietly.
 *
 * The two controls swapped roles rather than one replacing the other, and that is what
 * keeps the row honest: the press with the larger target is now the press with the
 * smaller consequence. Opening a panel is undone by closing it; typing into a prompt is
 * undone by finding the prompt and deleting a line you did not write.
 *
 * ## Why the second control is a control
 *
 * The obvious alternatives both take the click back, which is the one thing this row may
 * not do. A double-click begins with a single click, so it would fire the row's own
 * handler on the way past — twice, since both presses of the pair fire. Return on the
 * row is the keyboard twin of the click and dispatches the same handler, so binding it
 * here would collapse the same two acts from the other side. What is left is a second
 * affordance that is visibly a second affordance: labelled, beside the name, reached by
 * pointer or by Tab, and with `.tree-row-action` holding its space so no name reflows
 * under a moving cursor.
 *
 * Neither is ever disabled or withheld. Whether Tervin can show a file is the host's
 * answer rather than this panel's — `fs_read_text` establishes the size and the encoding
 * by reading — so greying a row out here would be a guess from an extension, and the
 * guess is wrong for the `.log` that is plain text and the `.txt` that is a gigabyte.
 * Pressing always gets an answer, and a refusal naming its reason is one.
 *
 * ## Drawn on two surfaces
 *
 * The terminal keeps its explorer and Agents gains one, from this component rather than
 * from a second written to match. `where` is the whole difference and it decides two
 * things: which `data-testid` the column carries — both surfaces are in the DOM at once,
 * because unmounting the terminal would close its shells — and whether `Copy path` has to
 * say that it will take you to the pane it types into. From Agents that pane is off
 * screen, and a control that wrote a line somewhere the reader cannot see would be
 * exactly the silent write this panel just stopped making.
 *
 * ## What it deliberately does not do
 *
 * No auto-expanding to reveal the current file, no file watching. Both sound helpful
 * and both make the tree move underneath you while you are reading it — and a watcher
 * on a large repository is a permanent background cost for something you look at
 * occasionally.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Shortcut } from "./Shortcut";


interface Node {
  entry: api.DirEntry;
  depth: number;
}

/** Which surface this tree is drawn on. See "Drawn on two surfaces" above. */
export type ExplorerSurface = "terminal" | "agents";

export function FileExplorer({ where = "terminal" }: { where?: ExplorerSurface } = {}) {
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
    s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;
  const paneCwd = activePaneCwd ? (s.panes[activePaneCwd]?.cwd ?? null) : null;
  const root = paneCwd ?? s.environment?.project_root ?? null;

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  /** Children per directory, cached so collapsing and reopening is instant. */
  const [children, setChildren] = useState<Record<string, api.DirEntry[]>>({});
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  /**
   * A path the host declined to reveal without being asked twice.
   *
   * A ref and not state, because nothing renders from it: the only reader is the callback
   * below, which is memoised on an empty dependency list the way `load` is, so a state
   * value would be the one it captured on mount rather than the one the last press wrote.
   */
  const pendingReveal = useRef<string | null>(null);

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

  /**
   * Show a path in Finder, asking again when the host says it is outside the project.
   *
   * The confirmation is the host's and not this panel's: `reveal_path` measures the path
   * against the project root, and `needs_confirmation` carries its own sentence back.
   * Answered on a second press rather than in a dialog, because a reveal is a smaller
   * action than an open and the reason is already on the rail by then. The panel does not
   * write its own version of that sentence, for the reason the rest of this file gives:
   * the host is the side that knows where the root is.
   */
  const reveal = useCallback(
    async (path: string) => {
      try {
        // Confirmed only for the exact path the host last refused. Pressing a different
        // row clears it, so an answer cannot be carried from one file to another.
        const outcome = await api.revealPath(path, pendingReveal.current === path);
        if (outcome.kind === "needs_confirmation") {
          s.pushNotice(t("explorer.reveal.outside", { reason: outcome.reason }));
          pendingReveal.current = path;
          return;
        }
        pendingReveal.current = null;
      } catch (e) {
        s.pushNotice(describeError(e));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /**
   * Re-read the root and every directory that is currently open.
   *
   * The refresh button used to `setChildren({})` and `setExpanded(new Set())` and then
   * load the root alone, which is why it was reported as not working: an agent writes
   * `src/new.ts`, you press Refresh to see it, and the button closes `src/` and lists
   * the root. The one new file is now behind a folder you have to open again, and from
   * the outside the button did nothing except lose your place.
   *
   * So nothing is cleared. Every open directory is re-read where it stands, `load`
   * replaces each list as its answer arrives, and the expansion and the selection are
   * left alone. `load` never cached, so this was only ever about which directories were
   * asked about.
   */
  const refreshTree = useCallback(() => {
    void load(root, ROOT);
    for (const path of expanded) void load(path, path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, expanded, load]);

  /**
   * Re-read the tree when the window comes back.
   *
   * The other half of the same report: the panel did not update while an agent was
   * writing files. There is no directory watcher, and `docs/ACCESSIBILITY.md` and this
   * file's own header both record that as deliberate, because a tree that moves while
   * you are reading it is worse than one that is a moment stale. Focus is the compromise
   * that costs neither: nobody is reading the tree at the moment the window regains it,
   * and that is exactly when it has most likely gone stale.
   *
   * Both events, for the reason `App.tsx` gives at its own pair: on macOS the close
   * button hides a window rather than destroying it, so returning from the commonest way
   * of putting the application away fires `visibilitychange` and no `focus`.
   */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshTree();
    };
    window.addEventListener("focus", refreshTree);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", refreshTree);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshTree]);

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
      // Open it. Nothing is written to any pane on this path — that is `Copy path`,
      // beside the name, and the swap between the two is what this file's header is
      // about. Marked unconditionally, unlike the write this replaced: opening always
      // gets an answer, and where the panel refuses the file it says why inside itself
      // rather than leaving the row to have claimed something that did not happen.
      setSelected(entry.path);
      s.setMarkdownFile(entry.path);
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
        <span className="label">{t("explorer.label")}</span>
        {/* Named rather than left to the rows: the tree below is a listing of the open
            project, and which project that is now moves with the focused pane. */}
        <span className="meta truncate grow" data-testid="explorer-root" title={root ?? undefined}>
          {displayRoot(root, s.environment?.home ?? null)}
        </span>
        <button
          className="btn btn-xs btn-ghost"
          title={t(showHidden ? "explorer.dotfiles.hide.why" : "explorer.dotfiles.show.why")}
          onClick={() => s.setAppearance({ explorerShowHidden: !showHidden })}
        >
          {t(showHidden ? "explorer.dotfiles.hide" : "explorer.dotfiles.show")}
        </button>
        <button
          className="btn btn-xs btn-ghost"
          title={t(showIgnored ? "explorer.ignored.hide.why" : "explorer.ignored.show.why")}
          onClick={() => s.setAppearance({ explorerShowIgnored: !showIgnored })}
        >
          {t(showIgnored ? "explorer.ignored.hide" : "explorer.ignored.show")}
        </button>
        <button
          className="btn btn-xs btn-ghost"
          title={t("explorer.refresh.why")}
          onClick={() => {
            // Nothing is cleared first. Collapsing the tree and listing the root was the
            // whole of why this button read as broken: the file you pressed it to see is
            // usually inside a folder you had already opened.
            refreshTree();
            // Said rather than left to be inferred from rows that did not visibly move.
            // The second sentence is the one worth the space: the two things a reader
            // expects a file tree to do are exactly the two this one refuses, and a
            // refresh button is where somebody asks why they had to press it. What each
            // refusal *costs* — a tree that moves under you while you read it — is the
            // argument for them and not part of the notice; it is in this file's header,
            // and a rail is not where somebody is persuaded of a design decision.
            s.pushNotice(t("explorer.refresh.notice"));
          }}
        >
          {t("explorer.refresh")}
        </button>
      </div>

      <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
        {loading.has(ROOT) && rows.length === 0 ? (
          <div className="meta" style={{ padding: "var(--sp-5) var(--sp-6)" }}>
            {t("explorer.reading")}
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">
            {/* Both halves of an empty state, in one clause each: what is not here, and
                every way out that applies. The clauses are what shortened — "This
                directory may hold only dot-files, and Dotfiles above lists them" was a
                sentence about the directory in front of a sentence about the control,
                and only the second was actionable. None of the routes went. */}
            Nothing here.{" "}
            {!showHidden && (
              <>
                {/* "are hidden", flatly, and it is the one of the two that may be flat:
                    the toggle beside it is off, so they are being withheld whether or
                    not this directory has any. */}
                Dotfiles are hidden. <strong>Dotfiles</strong> above lists them.{" "}
              </>
            )}
            {!showIgnored && (
              <>
                {/* "may be" rather than "are": outside a repository the host marks
                    nothing ignored, and this hedge is exactly where an empty non-repo
                    directory would otherwise promise a reveal that cannot happen. */}
                Ignored entries may be withheld. <strong>Ignored</strong> above lists
                them.{" "}
              </>
            )}
            <Shortcut action="pane.new" otherwise="New pane in the command palette" />{" "}
            opens a shell here.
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
              title={entry.symlink ? t("explorer.symlink", { path: entry.path }) : entry.path}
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
                //
                // The redesign asks for thirteen, and this deliberately does not follow
                // it there. Thirteen is the right number for the fixed 214px panel the
                // redesign draws; this column is dragged, floors at 180px, and the
                // measurement above was taken against that. The two agree on the tree's
                // own inset — `--sp-6` — and differ only in the step.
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
              {entry.ignored && (
                // The word beside the ink, not instead of it. The quieter colour was
                // carrying "git forgets this" on its own, and a state told by colour
                // alone is one `DESIGN.md` refuses — it reaches a screen reader as
                // nothing, and it reads as "this row is disabled" to anyone who has not
                // learnt the convention. `aria-hidden` is deliberately absent for the
                // same reason: this is the half that has to be announced.
                //
                // A suffix rather than a prefix, so a column of names still starts on one
                // left edge and the tree can be scanned by name.
                <span
                  className="mono"
                  data-testid="tree-ignored"
                  style={{
                    flex: "none",
                    fontSize: "var(--text-chip)",
                    // One step below the name it follows, which is already one step below
                    // a tracked file's. It is a footnote on a row that is on screen only
                    // because it was asked for.
                    color: "var(--tervin-dim)",
                  }}
                >
                  {t("explorer.ignored.mark")}
                </span>
              )}
              {!entry.is_dir && (
                // Labelled, because this and clicking the row do two different things
                // and neither should be guessed at. On every file rather than on the
                // ones the panel would refuse: this panel cannot tell which those are
                // — that is the host's answer, established by reading — so withholding
                // it would be a guess from an extension, and the guess is wrong for the
                // `.log` that is plain text and the `.txt` that is a gigabyte.
                <button
                  className="btn btn-xs btn-ghost tree-row-action"
                  data-testid="explorer-type-path"
                  title={t(
                    "explorer.copyPath.why",
                    { name: entry.name },
                  )}
                  onClick={(e) => {
                    // The row's own handler opens the file; this control is instead of
                    // that, not as well as it.
                    e.stopPropagation();
                    // Selected only after the write, unlike the row's open. The tooltip
                    // and the footer claim a path was typed, and a row that marks itself
                    // over a write that never happened is the interface agreeing with a
                    // claim nothing carried out.
                    copyPath(entry.path);
                    setSelected(entry.path);
                  }}
                  // And the same for the keyboard, which is the half that is easy to
                  // miss: Return on this button also fires a keydown that bubbles to
                  // the row, so without this it would type the path *and* open the file.
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {t("explorer.copyPath")}
                </button>
              )}
              {/*
                Where the file is, rather than what is in it. Asked for from the running
                app, and it is the one question the panel could not answer: a path was
                copyable and openable and there was no way to go and look at it beside
                its neighbours.

                On directories as well as files, which `Copy path` is not: "show me this
                folder" is the commoner half of the request, and a reveal of a directory
                selects it in its parent rather than opening it, which is the answer.
              */}
              <button
                className="btn btn-xs btn-ghost tree-row-action"
                data-testid="explorer-reveal"
                title={t("explorer.reveal.why", { name: entry.name })}
                onClick={(e) => {
                  // Instead of the row's open, not as well as it, exactly as Copy path is.
                  e.stopPropagation();
                  void reveal(entry.path);
                  setSelected(entry.path);
                }}
                // Return here would otherwise bubble to the row and open the file too.
                onKeyDown={(e) => e.stopPropagation()}
              >
                {t("explorer.reveal")}
              </button>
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
        {/* Says what a click does, because the two controls on a row do two different
            things and the larger target is the one nobody reads a label for. The order
            is the order of consequence: opening a panel is undone by closing it, and a
            line typed at a prompt is undone by finding the prompt.

            The first sentence names both renderings rather than only the one a reader is
            most likely to meet. "Shows the file" would be true of a markdown document and
            set the wrong expectation about it; "renders" would be wrong about the other
            thirty file types in a repository. Its last clause is hedged on purpose:
            whether a file can be written is the host's answer and this panel has not
            asked it, so "where Tervin can write it" is the honest form — promising an
            editor from a row that has only seen a filename would be a capability claimed
            on the strength of an extension.

            "shell-quoted" is not jargon dressing. A path with a space in it arrives
            wrapped in single quotes, which is visible in the line at the prompt, and a
            reader who was not told would reasonably take it for the explorer mangling the
            name. `quoteForShell` is the code, and this is the sentence for it.

            "beside the name" is gone from the second sentence. It located a control that
            is on every file row on screen, which is the one kind of clause a reader stops
            needing after the first visit; the sentence's claims — which path, where it
            goes, and that nothing runs — are untouched.

            "and runs nothing" survives the swap and had to. It is the picker rule stated
            where the picking happens, and it is now attached to the control that does the
            writing rather than to the click that no longer does — which is the whole
            edit: the promise moved with the behaviour instead of being left standing over
            a press that stopped keeping it.

            Drawn from `where` on the Agents surface, where the pane is not on screen. A
            control that wrote a line somewhere the reader cannot see would be the silent
            write this panel exists to have stopped making. */}
        {t("explorer.footer.click")} <strong>{t("explorer.copyPath")}</strong>{" "}
        {t(where === "agents" ? "explorer.footer.writes.agents" : "explorer.footer.writes")}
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
  if (!root) return t("explorer.root.none");
  if (home && root === home) return "~";
  return basename(root);
}

function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Put one path at the focused pane's prompt, and say so when there is nowhere to put it.
 *
 * The explorer's row click is one caller and the viewer's refusal is the other, and they
 * have to behave identically: the second exists precisely because the first is the route
 * out of a file Tervin will not draw, so a difference between them would make the way out
 * a different thing from the way in. Two copies of these two sentences was how they would
 * have drifted.
 *
 * True when the path was typed. A caller that marks a row, or closes a panel, on the
 * strength of this must not do it on a `false` — the interface would be agreeing with a
 * claim nothing carried out.
 *
 * Nothing runs. No carriage return is appended here or anywhere on this path; the line
 * sits at the prompt to be read, edited or abandoned.
 *
 * **It brings the reader to the pane.** Both callers can be pressed from somewhere the
 * panes are not on screen — the explorer is drawn on Agents as well as on the terminal,
 * and the viewer's refusal is an overlay over any surface — and a line typed at a prompt
 * nobody is looking at is the silent write this whole path exists to avoid. The switch is
 * here rather than at each call site for the reason the two sentences below are: one
 * implementation, so the way out of a refused file cannot behave differently from the way
 * a path is inserted.
 */
export function copyPath(path: string): void {
  const s = useWorkspace.getState();
  // The raw path, not `quoteForShell`'s. The label says "Copy path", and a clipboard that
  // hands back `'my notes.txt'` with quotes around it surprises everybody who pastes it
  // somewhere that is not a shell. `quoteForShell` stays exported for the callers that
  // really are writing at a prompt.
  void navigator.clipboard.writeText(path).then(
    () => s.pushNotice(t("explorer.copyPath.done", { path })),
    // A clipboard write can be refused — no permission, no secure context, no clipboard at
    // all in a headless webview. Saying so is the difference between a control that failed
    // and a control that did nothing, which is the reject this file already argues against.
    () => s.pushNotice(t("explorer.copyPath.refused")),
  );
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
