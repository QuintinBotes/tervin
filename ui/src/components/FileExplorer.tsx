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
 * ## Everything else is on a menu the right button opens
 *
 * A file's path, an insert at the prompt and a reveal in Finder all live on a row menu,
 * summoned with `contextmenu` or with Shift-F10 on the focused row.
 *
 * They were two labelled buttons in the row itself, and the reason they moved is width:
 * the column floors at 180px, *Copy path* and *Reveal* together spent about 130 of it,
 * and the filename, the only thing a tree row exists to show, was truncated to make
 * room for controls pressed once a session.
 *
 * The argument those buttons were built on ruled out the two obvious alternatives, and
 * it was right about both: a double-click begins with a single click, so it fires the
 * row's own handler on the way past; Return on the row is the keyboard twin of the click
 * and dispatches the same handler. **Neither objection reaches `contextmenu`**, which is
 * a separate event that raises no `click` at all. The row's open is untouched, and one
 * gesture still does one thing.
 *
 * **The keyboard route had to be built rather than inherited, and it is now better than
 * what it replaced.** `ACCESSIBILITY.md` recorded the old buttons as the one keyboard
 * claim on that page resting on reading a stylesheet instead of running something: they
 * were `visibility: hidden` until `:hover` or `:focus-within`, so Tab reached them only
 * because the row's own button revealed them first, and jsdom computes neither
 * pseudo-class. Shift-F10 and the `ContextMenu` key are the WAI-ARIA bindings, depend on
 * no cascade, and are asserted in `explorer.marks.dom.test.tsx`.
 *
 * `Open` is on the menu even though the row's click already opens. A menu listing only
 * the secondary acts asks the reader to know which act is primary before they can find
 * anything, and not having to know that is what a menu is for.
 *
 * ## Search asks the index, and never the tree
 *
 * The field above the rows does not filter what is drawn. It cannot: the tree is lazy,
 * so at the moment somebody types it usually holds the root and two directories they
 * happened to open, and a filter over that would answer "nothing here" for a file that
 * is plainly in the repository. That is the honesty rule failing at the exact keystroke
 * the reader asked for help, which is worse than having no search.
 *
 * So a non-empty query replaces the tree with results from `path_complete`, over the
 * file index that walked the whole project, and the empty query puts the tree back
 * with its expansion intact, because `expanded` is never cleared.
 *
 * **The index is bounded and says so.** It caps entries, depth and wall-clock time, so a
 * file the walk never reached is routine rather than exceptional. Every result list
 * therefore carries what was searched (`path_index_status` supplies the count), and a
 * capped walk is named whether or not anything matched. "No matches" is a claim this
 * panel is not entitled to make; "no matches in the 24,318 files this walk reached" is.
 *
 * **Nothing here honours the Dotfiles and Ignored controls.** Those decide what a
 * *listing* of one directory shows, and a search is the other question: somebody typing
 * a name is asking whether the file exists, not whether git tracks it. The index's own
 * gitignore handling still applies, because that is where the walk happened.
 *
 * ## Content search is the open files, and only those
 *
 * The second section searches the text of the files in `openFiles`, the ones already
 * opened in the panel, by reading each through `fs_read_text` and matching lines.
 *
 * Bounded to those on purpose. Searching the project's *text* is a different feature
 * with a different cost: it needs a content index or a ripgrep subprocess, it has to
 * decide about binary files and huge ones, and it is not something to grow into a file
 * tree by accident. What this is instead is the question a reader actually has with four
 * files open, "which of these mentioned that", answered from bytes the app has already
 * been given permission to read.
 *
 * A file `fs_read_text` refuses, over the size cap or not UTF-8, is **named** rather
 * than skipped. A content search that silently dropped the one file the answer was in
 * would be lying about its own scope, and the host already returns the reason as a
 * sentence.
 *
 * The two sections are never merged into one ranked list. A fuzzy path score and a
 * substring hit in a file's text are not comparable numbers, and `search_all` refuses
 * the same merge for the same reason: ordering them together would be a claim about
 * relevance that nobody computed.
 *
 * ## What it deliberately does not do
 *
 * No auto-expanding to reveal the current file, no file watching. Both sound helpful
 * and both make the tree move underneath you while you are reading it — and a watcher
 * on a large repository is a permanent background cost for something you look at
 * occasionally.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { HostNote } from "./HostNote";
import * as api from "../lib/api";
import { handOver } from "../lib/attach";
import { openFileInSplit } from "../lib/filepane";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Shortcut } from "./Shortcut";
import { FileChangeBar, type FileChange } from "./FileChange";
import { isUnder } from "./drafts";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";


interface Node {
  entry: api.DirEntry;
  depth: number;
}

/** Which surface this tree is drawn on. See "Drawn on two surfaces" above. */
/**
 * A tree row: a disclosure column, a mark and a name on one line. The left edge is a 2px
 * border reserved in `transparent` so selecting a row moves no text; the call site owns
 * `paddingLeft`, because it is the indent and changes per row.
 */
export const TREE_ROW =
  "flex w-full min-w-0 cursor-pointer items-center gap-1 border-l-2 border-transparent py-0.5 pr-4 text-left outline-none hover:bg-accent focus-visible:bg-accent aria-selected:border-primary aria-selected:bg-accent";

/** The one-line-of-mono face every name in the tree is drawn in. */
const NAME = "min-h-0 min-w-0 flex-1 overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap";

/** A note line inside the panel, at the panel inset. */
const NOTE = "text-xs text-muted-foreground";

/** Each level in, in pixels; the reasoning is at the row below. */
const INDENT_STEP = 10;

/** The panel inset (16, `px-4`) less the tree row's reserved 2px edge, so names start under the label. */
const ROW_INSET = 14;

export type ExplorerSurface = "terminal" | "agents";

/**
 * How long a keystroke waits before the search runs.
 *
 * Every query is one IPC round trip for paths and one `fs_read_text` per open file, and
 * a burst of them is wasted rather than merely early: only the last query's answer is
 * ever drawn. 90ms is under the ~100ms at which a person reads a response as caused by
 * what they typed, so the field still feels immediate while a word typed at a normal
 * 200ms-per-character costs one search instead of five.
 *
 * Deliberately not zero even though the path index is an in-memory snapshot that touches
 * no filesystem. The content half reads real files, and it is the half that would be
 * re-run per keystroke without this.
 */
const SEARCH_DEBOUNCE_MS = 90;

/**
 * How many path results are asked for.
 *
 * The panel is one narrow scrolling column and nobody reads the fortieth fuzzy match;
 * past that the list is answering a different question ("what is in this repository")
 * that the tree below already answers better. `path_complete` ranks before it truncates,
 * so this drops the worst matches rather than an arbitrary slice.
 */
const PATH_RESULT_LIMIT = 40;

/**
 * How many matching lines are kept per open file.
 *
 * A query like `import` matches a hundred lines in one file and would bury the other
 * three files' results under it. Five is enough to see whether this is the file you
 * meant; the count of what is not shown is drawn beneath them, so the truncation is
 * visible rather than silent.
 */
const CONTENT_MATCHES_PER_FILE = 5;

/**
 * How much of a matching line is kept.
 *
 * A minified file is one line several megabytes long, and putting it in a React tree
 * costs the window. Trimmed at both ends of what is stored, not merely hidden with CSS.
 */
const CONTENT_LINE_CAP = 240;

/** One matching line in one open file. */
interface TextHit {
  /** 1-based, as an editor counts. */
  line: number;
  text: string;
}

/** What one open file answered. */
interface FileMatches {
  path: string;
  /** Capped at {@link CONTENT_MATCHES_PER_FILE}. */
  hits: TextHit[];
  /**
   * Every line that matched, including the ones not kept.
   *
   * Counted rather than derived from `hits.length`, so the row beneath them can say how
   * many are not shown. A cap that hides its own size is a result list quietly claiming
   * to be complete.
   */
  total: number;
}

/** An open file the panel could not read, with the host's own reason. */
interface Refusal {
  path: string;
  reason: string;
}

/** Which row a menu is open for, and where it was summoned. */
interface RowMenuState {
  x: number;
  y: number;
  path: string;
  name: string;
  isDir: boolean;
  /** The directory the tree lists, which can be made in and not renamed from here. */
  isRoot?: boolean;
}

/**
 * The window of a long line to keep, centred on the match.
 *
 * A minified bundle is one line several megabytes long. Slicing from the start would
 * reliably cut the match off, so the kept window is centred on where the match actually
 * is and the elision is marked at whichever end lost text.
 */
function around(line: string, at: number): string {
  if (line.length <= CONTENT_LINE_CAP) return line;
  const start = Math.max(0, at - Math.floor(CONTENT_LINE_CAP / 3));
  const end = start + CONTENT_LINE_CAP;
  return `${start > 0 ? "…" : ""}${line.slice(start, end)}${end < line.length ? "…" : ""}`;
}

/**
 * Every line of one file that contains the query, capped, plus how many there were.
 *
 * Case-insensitive and a plain substring: not a regex, because a query typed into a
 * search box is a string somebody means literally, and `.` or `(` from a filename would
 * otherwise silently change what is matched.
 */
function matchesIn(text: string, needle: string): { hits: TextHit[]; total: number } {
  const lower = needle.toLowerCase();
  const hits: TextHit[] = [];
  let total = 0;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const at = line.toLowerCase().indexOf(lower);
    if (at === -1) continue;
    total += 1;
    // Counting continues past the cap: `total` is the honest number and the loop cannot
    // stop early without giving it up.
    if (hits.length < CONTENT_MATCHES_PER_FILE) {
      hits.push({ line: i + 1, text: around(line, at) });
    }
  }
  return { hits, total };
}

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
  const activePane = activePaneCwd ? s.panes[activePaneCwd] : undefined;
  // A remote pane's directory is on the other machine; what is listed here is this one's.
  const paneCwd = activePane && !activePane.remote ? activePane.cwd : null;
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

  /**
   * The open row menu, or `null`.
   *
   * Coordinates rather than an anchor element: the menu is `position: fixed` and the row
   * under it scrolls, so a menu that tracked its row would slide off the panel while
   * open. Pinned where it was summoned, which is what every platform menu does.
   */
  const [menu, setMenu] = useState<RowMenuState | null>(null);

  /**
   * Open the menu for a row, from a pointer or from the keyboard.
   *
   * The keyboard route passes the row's own rectangle, because Shift-F10 has no pointer
   * position and a menu at 0,0 is a menu somewhere else on the screen.
   */
  const openMenu = useCallback((at: RowMenuState) => {
    setSelected(at.path);
    setMenu(at);
  }, []);

  // Closed by anything that moves the window or the rows under it. A menu pinned to a
  // coordinate is wrong the moment either changes, and a stale menu still acts on the
  // row it was opened for, so it goes rather than follows.
  useEffect(() => {
    if (menu === null) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Stopped here rather than allowed to continue: Escape closing a menu and Escape
        // reaching the shell are different acts, and the pane is one keypress away.
        e.preventDefault();
        e.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    // Capture, so a click that lands on another control closes this before that control
    // runs, which is the ordering every platform menu has.
    const away = (e: MouseEvent) => {
      // The menu's own rows are pressed with the same event, and closing first takes the row
      // away before its click.
      if (!(e.target as Element | null)?.closest?.('[data-testid="explorer-menu"]')) close();
    };
    window.addEventListener("mousedown", away, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("mousedown", away, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [menu]);

  /**
   * The keyboard opener, shared by every row on both lists.
   *
   * Shift-F10 is the WAI-ARIA binding and `ContextMenu` is the key some keyboards carry;
   * both are what a screen-reader user reaches for. This is the half that makes replacing
   * two visible buttons with a menu an even trade rather than a loss; see the header.
   */
  const menuKeyDown = useCallback(
    (e: React.KeyboardEvent, path: string, name: string, isDir: boolean) => {
      if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return false;
      e.preventDefault();
      e.stopPropagation();
      const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu({ x: box.left + box.width / 2, y: box.bottom, path, name, isDir });
      return true;
    },
    [openMenu],
  );

  // ------------------------------------------------------------------ search

  const [query, setQuery] = useState("");
  const [pathHits, setPathHits] = useState<api.Completion[]>([]);
  const [fileHits, setFileHits] = useState<FileMatches[]>([]);
  const [refusals, setRefusals] = useState<Refusal[]>([]);
  const [index, setIndex] = useState<api.IndexStatus | null>(null);
  const [searching, setSearching] = useState(false);
  /**
   * A search that failed, shown where the results would be.
   *
   * Not pushed to the notice rail: the rail is for things that happened once, and a
   * search re-runs on every keystroke, so a failing index would write a line per keypress.
   * Shown in place and replaced by the next answer.
   */
  const [failure, setFailure] = useState<string | null>(null);

  const openFiles = s.openFiles;
  /**
   * A stable identity for the open set.
   *
   * `openFiles` is rebuilt by zustand on every store write, so depending on the array
   * would re-run the search whenever anything anywhere changed. The joined string only
   * changes when the set does.
   */
  const openKey = openFiles.join("\n");
  const trimmed = query.trim();
  const isSearch = trimmed !== "";

  useEffect(() => {
    if (trimmed === "") {
      setPathHits([]);
      setFileHits([]);
      setRefusals([]);
      setIndex(null);
      setFailure(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    /**
     * Which answers may still be drawn.
     *
     * Two searches can be in flight when typing outruns the round trip, and they do not
     * necessarily come back in order. The flag is cleared by cleanup before the next
     * effect runs, so only the newest query's answer reaches state and an older one that
     * lands late is dropped rather than overwriting it.
     */
    let live = true;
    const handle = setTimeout(() => {
      void (async () => {
        try {
          // Asked per search rather than cached: a rebuild can land between two
          // keystrokes, and a stale count is exactly the kind of number this panel is
          // not allowed to print beside a result list.
          const status = await api.pathIndexStatus();
          if (!live) return;
          // The index keeps paths relative to its own root, and is asked in them. A row here
          // opens, renames or trashes a file, so what comes back is made whole.
          const base = `${status.root}/`;
          const within = root === status.root ? null : root?.startsWith(base) ? root.slice(base.length) : root;
          const paths = await api.pathComplete(trimmed, "any", within, PATH_RESULT_LIMIT);
          if (!live) return;
          setPathHits(
            paths.map((hit) =>
              hit.path.startsWith("/")
                ? hit
                : { ...hit, path: base + hit.path, positions: hit.positions.map((p) => p + base.length) },
            ),
          );
          setIndex(status);

          // The open files, read in parallel. Each is already inside the project and
          // already subject to `fs_read_text`'s own size and encoding limits, so this
          // adds no reach: it reads what the panel would read if you clicked the row.
          const answers = await Promise.all(
            openFiles.map(async (path) => {
              try {
                const file = await api.fsReadText(path);
                return { path, file, reason: null as string | null };
              } catch (e) {
                return { path, file: null, reason: describeError(e) };
              }
            }),
          );
          if (!live) return;

          const found: FileMatches[] = [];
          const refused: Refusal[] = [];
          for (const answer of answers) {
            if (answer.file === null) {
              refused.push({ path: answer.path, reason: answer.reason ?? "" });
              continue;
            }
            const { hits, total } = matchesIn(answer.file.text, trimmed);
            if (total > 0) found.push({ path: answer.path, hits, total });
          }
          setFileHits(found);
          setRefusals(refused);
          setFailure(null);
        } catch (e) {
          if (!live) return;
          // The path half failed, which is the half that decides whether there is a
          // result list at all. Said rather than drawn as an empty one: "no matches" and
          // "the index could not be asked" are different answers.
          setPathHits([]);
          setFileHits([]);
          setRefusals([]);
          setIndex(null);
          setFailure(describeError(e));
        } finally {
          if (live) setSearching(false);
        }
      })();
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(handle);
    };
    // `openFiles` is covered by `openKey`; depending on the array itself would re-run
    // this on every unrelated store write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, openKey, root]);

  /** Open a result. The same act as clicking a file in the tree, and deliberately so. */
  const openHit = useCallback(
    (path: string) => {
      setSelected(path);
      s.setMarkdownFile(path);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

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
  const reread = useCallback(
    (open: Set<string>) => {
      void load(root, ROOT);
      for (const path of open) void load(path, path);
    },
    [root, load],
  );
  const refreshTree = useCallback(() => reread(expanded), [reread, expanded]);

  /** The bar that makes, renames or trashes one entry, or `null`. */
  const [change, setChange] = useState<FileChange | null>(null);
  const list = useRef<HTMLDivElement | null>(null);

  /** Draw the tree as a finished change left it, with every other folder still open. */
  function changed(done: FileChange, to: string | null) {
    setChange(null);
    const open = new Set<string>();
    if (done.kind === "file" || done.kind === "folder") {
      for (const path of expanded) open.add(path);
      // Opened, or the new row is behind a closed folder.
      if (done.at !== root) open.add(done.at);
    } else {
      for (const path of expanded) {
        if (!isUnder(path, done.at)) open.add(path);
        else if (to !== null) open.add(to + path.slice(done.at.length));
      }
      // What was read under the old name. Kept, a later folder of that name would open on it.
      setChildren((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([path]) => !isUnder(path, done.at))),
      );
    }
    setExpanded(open);
    setSelected(to);
    reread(open);
  }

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
    setChange(null);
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
    <div className="tv flex h-full min-h-0 w-full min-w-0 flex-col bg-background text-foreground">
      <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
        <span className="text-xs font-medium text-muted-foreground">{t("explorer.label")}</span>
        {/* Named rather than left to the rows: the tree below is a listing of the open
            project, and which project that is now moves with the focused pane. */}
        <span className={`${NOTE} min-h-0 min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap`} data-testid="explorer-root" title={root ?? undefined}>
          {displayRoot(root, s.environment?.home ?? null)}
        </span>
        {root !== null && (
          <Button
            variant="ghost"
            size="xs"
            data-testid={`explorer-new-${where}`}
            title={t("explorer.new.why", { name: displayRoot(root, s.environment?.home ?? null) })}
            aria-haspopup="menu"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const name = displayRoot(root, s.environment?.home ?? null);
              setMenu({ x: box.left, y: box.bottom, path: root, name, isDir: true, isRoot: true });
            }}
          >
            {t("explorer.new")}
          </Button>
        )}
        <Button
          variant="ghost"
          size="xs"
          title={t(showHidden ? "explorer.dotfiles.hide.why" : "explorer.dotfiles.show.why")}
          onClick={() => s.setAppearance({ explorerShowHidden: !showHidden })}
        >
          {t(showHidden ? "explorer.dotfiles.hide" : "explorer.dotfiles.show")}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          title={t(showIgnored ? "explorer.ignored.hide.why" : "explorer.ignored.show.why")}
          onClick={() => s.setAppearance({ explorerShowIgnored: !showIgnored })}
        >
          {t(showIgnored ? "explorer.ignored.hide" : "explorer.ignored.show")}
        </Button>
        <Button
          variant="ghost"
          size="xs"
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
        </Button>
      </div>

      <HostNote of="files" />

      {/* Its own row rather than a control in the header. The header is already five
          items wide at a column that floors at 180px, and a field that shares a line with
          four buttons is a field nobody can type a path into. */}
      <div className="flex min-w-0 flex-none items-center gap-2 border-b px-4 py-2">
        <Input
          data-testid={`explorer-search-${where}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Escape clears the field and stops there. This is an inline control and not
            // an overlay, so `overlayOpen()` does not cover it, and without the stop the key
            // would carry on to the focused pane, where Escape is a real keystroke that
            // `vim` and every readline binding depend on. Clearing a search box and
            // leaving insert mode are not the same act and must not be one press.
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setQuery("");
            }
          }}
          placeholder={t("explorer.search.placeholder")}
          aria-label={t("explorer.search.label")}
          spellCheck={false}
          className="min-h-0 min-w-0 flex-1 font-mono text-xs"
        />
        {isSearch && (
          <Button
            variant="ghost"
            size="xs"
            data-testid={`explorer-search-clear-${where}`}
            title={t("explorer.search.clear.why")}
            onClick={() => setQuery("")}
          >
            {t("explorer.search.clear")}
          </Button>
        )}
      </div>

      {change && (
        <FileChangeBar
          key={`${change.kind}:${change.at}`}
          change={change}
          onDone={(to) => changed(change, to)}
          onCancel={() => {
            setChange(null);
            // Back to the row it was about, or the keyboard is left nowhere.
            list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
          }}
        />
      )}

      <div ref={list} className="min-h-0 min-w-0 flex-1 overflow-auto">
        {isSearch ? (
          <SearchResults
            failure={failure}
            searching={searching}
            index={index}
            pathHits={pathHits}
            fileHits={fileHits}
            refusals={refusals}
            openCount={openFiles.length}
            selected={selected}
            onOpen={openHit}
            onMenu={openMenu}
            onMenuKey={menuKeyDown}
            root={root}
          />
        ) : loading.has(ROOT) && rows.length === 0 ? (
          <div className={`${NOTE} px-4 py-3`}>
            {t("explorer.reading")}
          </div>
        ) : rows.length === 0 ? (
          <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">
            {/* Both halves of an empty state, in one clause each: what is not here, and
                every way out that applies. The clauses are what shortened — "This
                directory may hold only dot-files, and Dotfiles above lists them" was a
                sentence about the directory in front of a sentence about the control,
                and only the second was actionable. None of the routes went. */}{t("fileExplorer.nothingHere")}{" "}{!showHidden && (
              <>
                {/* "are hidden", flatly, and it is the one of the two that may be flat:
                    the toggle beside it is off, so they are being withheld whether or
                    not this directory has any. */}{t("fileExplorer.dotfilesAreHidden")}{" "}<strong>{t("fileExplorer.dotfiles")}</strong>{" "}{t("fileExplorer.aboveListsThem")}{" "}</>
            )}
            {!showIgnored && (
              <>
                {/* "may be" rather than "are": outside a repository the host marks
                    nothing ignored, and this hedge is exactly where an empty non-repo
                    directory would otherwise promise a reveal that cannot happen. */}{t("fileExplorer.ignoredEntriesMayBeWithheld")}{" "}<strong>{t("fileExplorer.ignored")}</strong>{" "}{t("fileExplorer.aboveListsThem")}{" "}</>
            )}
            <Shortcut action="tab.new" otherwise={t("fileExplorer.newTabInTheCommand")} />{" "}{t("fileExplorer.opensAShellHere")}</div>
        ) : (
          rows.map(({ entry, depth }) => (
            <div
              key={entry.path}
              role="treeitem"
              aria-expanded={entry.is_dir ? expanded.has(entry.path) : undefined}
              aria-selected={selected === entry.path}
              tabIndex={0}
              className={TREE_ROW}
              onClick={() => toggle(entry)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu({
                  x: e.clientX,
                  y: e.clientY,
                  path: entry.path,
                  name: entry.name,
                  isDir: entry.is_dir,
                });
              }}
              onKeyDown={(e) => {
                if (menuKeyDown(e, entry.path, entry.name, entry.is_dir)) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  toggle(entry);
                }
              }}
              title={entry.symlink ? t("explorer.symlink", { path: entry.path }) : entry.path}
              // Indent by depth, with the disclosure column reserved so names line up
              // whether or not a row has one.
              //
              // The root row starts at the panel inset less the 2px edge the row reserves
              // on its left for the selection marker: a border sits outside the padding
              // box, so the subtraction is what puts a top-level name under the `Files`
              // label in the header rather than two pixels right of it.
              //
              // Each level in is 10px. The indent is the only thing carrying the hierarchy
              // now that no rule runs under the rows, and it has to survive a column the
              // user has dragged narrow: at 13px a step, six levels of a real repository
              // spend 78px of a 220px column on nothing. Ten is the smallest step at which
              // the eye still reads two adjacent depths as different. The column is dragged
              // and floors at 180px, which is why the design's 13 is not followed here.
              style={{ paddingLeft: ROW_INSET + depth * INDENT_STEP }}
            >
              <span
                // The column is fixed rather than fitted so that a file's row and a
                // directory's row start their names at the same x. It stays 10px wide
                // now that the chevron fills it, which it did not when a fallback glyph
                // occupied half of it.
                className="flex w-2.5 flex-none"
              >
                {entry.is_dir ? <Chevron open={expanded.has(entry.path)} /> : null}
              </span>
              <TreeMark isDir={entry.is_dir} open={expanded.has(entry.path)} />
              <span
                // Directories read first; files are the quieter half of a tree.
                // An ignored entry is quieter than either, directory or not: it is
                // on screen because it was asked for, and the ink says "git forgets
                // this" alongside the word that follows it.
                className={`${NAME} ${
                  entry.ignored
                    ? "text-muted-foreground"
                    : entry.is_dir
                      ? "text-foreground"
                      : "text-foreground/80"
                }${entry.symlink ? " italic" : ""}`}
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
                  className="flex-none font-mono text-xs text-muted-foreground"
                  data-testid="tree-ignored"
                >
                  {t("explorer.ignored.mark")}
                </span>
              )}
              {loading.has(entry.path) && <span className={NOTE}>…</span>}
            </div>
          ))
        )}
      </div>

      {menu && (
        <RowMenu
          state={menu}
          onOpen={(path) => {
            setSelected(path);
            s.setMarkdownFile(path);
          }}
          onReveal={(path) => void reveal(path)}
          onChange={setChange}
          onClose={() => setMenu(null)}
          where={where}
        />
      )}

      <div className={`${NOTE} flex-none border-t px-4 py-2 text-pretty`}>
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
            goes, and that no Return goes with it — are untouched.

            "with no Return" survives the swap and had to. It is the picker rule stated
            where the picking happens, and it is now attached to the control that does the
            writing rather than to the click that no longer does — which is the whole
            edit: the promise moved with the behaviour instead of being left standing over
            a press that stopped keeping it. It was "and runs nothing" until
            pane-and-file-writes review round 4: the path is typed as if by hand, so a
            person's own binding of a printable key still acts on it, and the sentence
            claims only what Tervin sends.

            Drawn from `where` on the Agents surface, where the pane is not on screen. A
            control that wrote a line somewhere the reader cannot see would be the silent
            write this panel exists to have stopped making. */}
        {t("explorer.footer.click")} {t("explorer.footer.menu")}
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
 * Inline SVG rather than a font character, for the reason the tree mark records: the
 * bundled faces do not carry these, and a fallback glyph's advance is the platform's to
 * change.
 */
/**
 * The disclosure chevron: pointing right when the directory is closed, down when it is
 * open.
 *
 * Inline SVG rather than ▸ and ▾, which is the same argument the tree mark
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
/**
 * The row menu: everything a row can do that is not opening it.
 *
 * This replaced two labelled buttons that sat in the row itself, and the trade is about
 * width rather than taste. The column floors at 180px and *Copy path* and *Reveal*
 * together spent about 130 of it, so the filename, the only thing the row exists to
 * show, was truncated to make space for two controls that are pressed rarely.
 *
 * The argument the buttons were built on ruled out a double-click and Return, because
 * both begin with the row's own primary act and would fire it on the way past. Neither
 * objection reaches `contextmenu`: it is a separate event that does not raise `click` at
 * all, so the row's open is untouched and nothing is collapsed into one press.
 *
 * **The keyboard route is not lost, and this is the part that had to be built rather
 * than assumed.** `ACCESSIBILITY.md` used to record the old buttons as its one keyboard
 * claim resting on reading a stylesheet rather than running anything: they were
 * `visibility: hidden` until `:hover` or `:focus-within`, and Tab reached them only
 * because the row's own button revealed them first. That is now a menu opened by
 * Shift-F10 or the `ContextMenu` key on the focused row, which is the WAI-ARIA binding,
 * is testable in jsdom, and does not depend on a cascade.
 *
 * `Open` is on the menu even though the row's click already does it. A menu whose rows
 * are only the secondary acts asks the reader to know which act is primary before they
 * can find anything, and the point of a menu is that it does not require that.
 */
function RowMenu({
  state,
  onOpen,
  onReveal,
  onChange,
  onClose,
  where,
}: {
  state: RowMenuState;
  onOpen: (path: string) => void;
  onReveal: (path: string) => void;
  onChange: (change: FileChange) => void;
  onClose: () => void;
  where: ExplorerSurface;
}) {
  const s = useWorkspace();
  // `false` from `run` is a refusal it has already said, and the menu stays up for it.
  const items: { label: string; testid: string; run: () => boolean | void }[] = [];
  const { path, name, isDir } = state;
  // A folder's row makes things in it, and a file's row makes them beside it.
  const at = isDir ? path : path.slice(0, path.lastIndexOf("/"));
  const make = (["file", "folder"] as const).map((kind) => ({
    label: t(`explorer.menu.${kind}`),
    testid: `explorer-menu-${kind}`,
    run: () => onChange({ kind, at, name: isDir ? name : basename(at), isDir: true }),
  }));

  // Directories are not opened in the panel, since there is nothing to render, so the row
  // that would do nothing is absent rather than present and dim. Expanding one is what
  // the click already does.
  if (!state.isDir) {
    items.push({
      label: t("explorer.menu.open"),
      testid: "explorer-menu-open",
      run: () => onOpen(state.path),
    });
    items.push({
      label: t("viewer.split"),
      testid: "explorer-menu-split",
      run: () => openFileInSplit(state.path),
    });
  }
  items.push(
    {
      label: t("explorer.copyPath"),
      testid: "explorer-menu-copy",
      run: () => copyPath(state.path),
    },
    {
      // The path as a shell would need it, which is not the path a clipboard should
      // carry: `copyPath` deliberately writes the raw one because most destinations are
      // not shells. This is the other half, and it is the act the row's click used to
      // perform before opening replaced it.
      label: t("explorer.menu.insert"),
      testid: "explorer-menu-insert",
      run: () => {
        // The focused pane of the focused tab, resolved the way `DirectoryJump` resolves
        // it: the store holds it per tab, not globally.
        const st = useWorkspace.getState();
        const pane = st.tabs.find((tab) => tab.id === st.activeTabId)?.activePaneId ?? null;
        if (pane === null) {
          s.pushNotice(t("explorer.menu.insert.nopane"));
          return false;
        }
        // No carriage return, and nothing but the path. The picker rule: a path arrives at
        // the prompt where it can be read before it is submitted.
        const wrote = writeToPane(pane, quoteForShell(state.path));
        if (wrote !== "written") {
          s.pushNotice(paneWriteRefusal(wrote, t("app.notice.noShellForText")));
          return false;
        }
        if (where === "agents") s.setSurface("terminal");
      },
    },
    // A runtime is told a file's path and opens it itself, and a folder's is nothing it can open.
    ...(isDir
      ? []
      : [{ label: t("explorer.menu.agent"), testid: "explorer-menu-agent", run: () => handOver({ kind: "file", path }) }]),
    {
      label: t("explorer.reveal"),
      testid: "explorer-menu-reveal",
      run: () => onReveal(state.path),
    },
    ...make,
    ...(["rename", "trash"] as const).map((kind) => ({
      label: t(`explorer.menu.${kind}`),
      testid: `explorer-menu-${kind}`,
      run: () => onChange({ kind, at: path, name, isDir }),
    })),
  );
  // The folder the tree lists has no row, so what a row would act on is not offered for it.
  const rows = state.isRoot ? make : items;

  return (
    <div
      className="fixed z-[300] min-w-[200px] rounded-lg border bg-popover py-1 text-popover-foreground shadow-md"
      role="menu"
      aria-label={t("explorer.menu.label", { name: state.name })}
      data-testid="explorer-menu"
      style={{
        // Nudged inside the viewport so a menu summoned near an edge stays reachable.
        // Same arithmetic as the terminal's menu, against this one's own width and its 32px rows.
        left: Math.min(state.x, window.innerWidth - 220),
        top: Math.min(state.y, window.innerHeight - rows.length * 32 - 16),
      }}
    >
      {rows.map((item) => (
        <button
          key={item.testid}
          role="menuitem"
          data-testid={item.testid}
          onClick={() => {
            if (item.run() === false) return;
            onClose();
          }}
          className="flex h-8 w-full min-w-0 items-center gap-2 px-4 text-left text-sm text-foreground outline-none hover:bg-accent focus-visible:bg-accent"
        >
          <span className="min-h-0 min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">{item.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The matched characters of a fuzzy hit, marked.
 *
 * `path_complete` returns the indices it scored on, so the highlight is the matcher's own
 * answer rather than a second one written here. A UI that re-derived the spans would
 * eventually disagree with the ranking beside it, and the disagreement would be invisible.
 */
function Highlight({ text, positions }: { text: string; positions: number[] }) {
  if (positions.length === 0) return <>{text}</>;
  const marked = new Set(positions);
  const parts: React.ReactNode[] = [];
  let run = "";
  let runMarked = marked.has(0);
  for (let i = 0; i < text.length; i++) {
    const isMarked = marked.has(i);
    if (isMarked !== runMarked && run !== "") {
      parts.push(
        runMarked ? (
          <strong key={parts.length} className="text-foreground">
            {run}
          </strong>
        ) : (
          <span key={parts.length}>{run}</span>
        ),
      );
      run = "";
    }
    runMarked = isMarked;
    run += text[i];
  }
  if (run !== "") {
    parts.push(
      runMarked ? (
        <strong key={parts.length} className="text-foreground">
          {run}
        </strong>
      ) : (
        <span key={parts.length}>{run}</span>
      ),
    );
  }
  return <>{parts}</>;
}

/** A path shown against the open root, so a narrow column spends its width on the tail. */
function relativise(path: string, root: string | null): string {
  if (root && path.startsWith(root + "/")) return path.slice(root.length + 1);
  return path;
}

/** A section heading inside the results. */
function ResultHeading({ label }: { label: string }) {
  return (
    <div className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">
      {label}
    </div>
  );
}

/**
 * What a query found, in two sections that are never merged.
 *
 * See this file's header for why the sections stay apart and why each one states what it
 * searched. The rule this component exists to keep is that **no line here says "nothing
 * found" without saying where it looked**: an index that capped its walk and an open set
 * with no files in it are both routine, and both produce an empty list that means
 * something other than "the thing is not there".
 */
function SearchResults({
  failure,
  searching,
  index,
  pathHits,
  fileHits,
  refusals,
  openCount,
  selected,
  onOpen,
  onMenu,
  onMenuKey,
  root,
}: {
  failure: string | null;
  searching: boolean;
  index: api.IndexStatus | null;
  pathHits: api.Completion[];
  fileHits: FileMatches[];
  refusals: Refusal[];
  openCount: number;
  selected: string | null;
  onOpen: (path: string) => void;
  onMenu: (at: RowMenuState) => void;
  onMenuKey: (e: React.KeyboardEvent, path: string, name: string, isDir: boolean) => boolean;
  root: string | null;
}) {
  if (failure !== null) {
    return (
      <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground" data-testid="explorer-search-failed">
        {failure}
      </div>
    );
  }
  // Only while there is nothing to show. Once a list is up, re-running on the next
  // keystroke must not blank it: a result list that flickers to "Searching…" between
  // characters is unreadable, and the answer it replaces is nearly always still right.
  if (searching && pathHits.length === 0 && fileHits.length === 0 && index === null) {
    return (
      <div className={`${NOTE} px-4 py-3`}>
        {t("explorer.search.searching")}
      </div>
    );
  }

  return (
    <div data-testid="explorer-search-results">
      <ResultHeading label={t("explorer.search.paths")} />
      {pathHits.length === 0 ? (
        <div className={`${NOTE} px-4 pb-2`}>
          {index === null
            ? t("explorer.search.paths.unindexed")
            : t("explorer.search.paths.none", {
                  n: index.files,
                  count: index.files.toLocaleString(),
                })}
        </div>
      ) : (
        pathHits.map((hit) => (
          <div
            key={hit.path}
            role="option"
            aria-selected={selected === hit.path}
            tabIndex={0}
            className={TREE_ROW}
            data-testid="explorer-search-path"
            onClick={() => onOpen(hit.path)}
            onContextMenu={(e) => {
              e.preventDefault();
              onMenu({
                x: e.clientX,
                y: e.clientY,
                path: hit.path,
                name: basename(hit.path),
                isDir: hit.is_dir,
              });
            }}
            onKeyDown={(e) => {
              if (onMenuKey(e, hit.path, basename(hit.path), hit.is_dir)) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen(hit.path);
              }
            }}
            title={hit.path}
            style={{ paddingLeft: ROW_INSET }}
          >
            <TreeMark isDir={hit.is_dir} open={false} />
            <span className={`${NAME} ${hit.is_dir ? "text-foreground" : "text-foreground/80"}`}>
              <Highlight
                text={relativise(hit.path, root)}
                // The scores index the absolute path the host matched on; the row draws
                // the relative one, so the marks shift by exactly what was trimmed.
                positions={hit.positions
                  .map((at) => at - (hit.path.length - relativise(hit.path, root).length))
                  .filter((at) => at >= 0)}
              />
            </span>
          </div>
        ))
      )}
      {/* Drawn whether or not anything matched: a capped walk qualifies every answer
          above it, including a full-looking list of forty. */}
      {index?.truncated === true && (
        <div className={`${NOTE} px-4 pb-2`} data-testid="explorer-search-truncated">
          {t("explorer.search.truncated", {
            count: (index.files + index.directories).toLocaleString(),
          })}
        </div>
      )}

      <ResultHeading label={t("explorer.search.content")} />
      {openCount === 0 ? (
        <div className={`${NOTE} px-4 pb-2`}>
          {t("explorer.search.content.empty")}
        </div>
      ) : fileHits.length === 0 ? (
        <div className={`${NOTE} px-4 pb-2`}>
          {t("explorer.search.content.none", { n: openCount })}
        </div>
      ) : (
        fileHits.map((file) => (
          <div key={file.path} data-testid="explorer-search-file">
            <div
              className={TREE_ROW}
              role="option"
              aria-selected={selected === file.path}
              tabIndex={0}
              onClick={() => onOpen(file.path)}
              onContextMenu={(e) => {
                e.preventDefault();
                onMenu({
                  x: e.clientX,
                  y: e.clientY,
                  path: file.path,
                  name: basename(file.path),
                  isDir: false,
                });
              }}
              onKeyDown={(e) => {
                if (onMenuKey(e, file.path, basename(file.path), false)) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(file.path);
                }
              }}
              title={file.path}
              style={{ paddingLeft: ROW_INSET }}
            >
              <TreeMark isDir={false} open={false} />
              <span className={`${NAME} text-foreground`}>
                {relativise(file.path, root)}
              </span>
            </div>
            {file.hits.map((hit) => (
              <div
                key={hit.line}
                data-testid="explorer-search-line"
                className="flex min-w-0 items-baseline gap-2 pr-4"
                style={{ paddingLeft: ROW_INSET + INDENT_STEP }}
              >
                <span
                  className="flex-none font-mono text-xs text-muted-foreground"
                  aria-label={t("explorer.search.content.line", { line: hit.line })}
                >
                  {hit.line}
                </span>
                <span className={`${NAME} text-foreground/80`}>
                  {hit.text}
                </span>
              </div>
            ))}
            {file.total > file.hits.length && (
              <div
                className={`${NOTE} pr-4 pb-2`}
                data-testid="explorer-search-more"
                style={{ paddingLeft: ROW_INSET + INDENT_STEP }}
              >
                {t("explorer.search.content.more", { n: file.total - file.hits.length })}
              </div>
            )}
          </div>
        ))
      )}
      {/* Named, never dropped. A content search that skipped the one file the answer was
          in, and said nothing, would be claiming a scope it did not have. */}
      {refusals.map((refusal) => (
        <div key={refusal.path} className={`${NOTE} px-4 pb-2`} data-testid="explorer-search-refused">
          {t("explorer.search.content.refused", {
            name: relativise(refusal.path, root),
            reason: refusal.reason,
          })}
        </div>
      ))}
    </div>
  );
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className="m-auto block size-2.5 flex-none text-muted-foreground"
      data-slot="tree-chevron"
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

export function TreeMark({ isDir, open }: { isDir: boolean; open: boolean }) {
  // 13px box, 1.25px strokes, drawn on a 16-unit grid and scaled — the same weight as
  // the hairlines around it, so the marks sit in the panel rather than on top of it.
  const path = isDir
    ? open
      ? "M2 12.5V4.5a1 1 0 0 1 1-1h3l1.5 2H13a1 1 0 0 1 1 1v1M2 12.5l1.8-4.2a1 1 0 0 1 .92-.6h9.4a.6.6 0 0 1 .55.85L13 12.5a1 1 0 0 1-.9.6H3a1 1 0 0 1-1-1Z"
      : "M2 12.2V4.8a1 1 0 0 1 1-1h3.2l1.5 2h5.3a1 1 0 0 1 1 1v5.4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
    : "M4 2.5h5L12.5 6v7.5a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1ZM9 2.5V6h3.5";

  return (
    <svg
      className="block size-[13px] flex-none opacity-75"
      data-slot="tree-mark"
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
 * No carriage return is appended here or anywhere on this path, and nothing is sent but
 * the path; what the line editor does with it is the person's own key bindings'.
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
