/**
 * The file panel: one file, read, edited and written back.
 *
 * `README.md`, `AGENTS.md`, a design document, a notebook — read inside Tervin instead
 * of in a pager that loses the table or an editor that opens a second window. And, since
 * the panel widened, any other readable file in the project: `FileView` draws those as
 * their own text and everything below this line is about the markdown half. A picture or a
 * PDF is `PictureFile`'s.
 *
 * The module is still called `MarkdownView` because `App.tsx` mounts it, `SpecsSurface`
 * and `Notebook` reach it, and renaming a component across four files is a second
 * concern in a diff about opening files. What it is, is the panel; what it renders
 * depends on the path it was given.
 *
 * ## Two modes, and only where there are two
 *
 * A markdown file has a source and a rendering of it, so it gets both: **Edit** is the
 * characters in the file and **Preview** is the document they make. Every other text
 * file has one — there is nothing to render a `Cargo.toml` *into* — so it is drawn in
 * one mode with no toggle at all. A Preview control that could not be pressed, or could
 * be pressed and changed nothing, is the silent disabled control `DESIGN.md` rejects;
 * the honest form of "there is nothing to preview" is an absence rather than a grey
 * button.
 *
 * "Edit" and "Preview" rather than the "Raw" the same pair is usually called. *Raw*
 * names the encoding, which is a fact about the bytes and not about what the reader can
 * do; *Edit* is the answer to "what does this mode let me do", which is the question
 * somebody looking at a toggle is asking.
 *
 * ## An unsaved edit is kept, never asked about
 *
 * Switching modes, following a link to another document, and closing the panel all
 * **keep** the edit: it goes into `DRAFTS`, in `drafts.ts`, keyed by path, and comes back when the
 * file does. Nothing on this path asks *are you sure* and nothing on it discards on a
 * single press.
 *
 * The alternative — a confirmation on the way out — is the design that loses work,
 * because it puts the destructive answer one keystroke from a dialog somebody is
 * dismissing to get back to what they were doing. Keeping costs a `Map` entry and
 * removes the class of mistake. The one route that does throw an edit away is armed and
 * then confirmed, which is the shape Review's revert and `ThemeEditor`'s delete
 * already use, and it says in the arming sentence that Tervin cannot bring the edit
 * back.
 *
 * ## What a file that cannot be written gets
 *
 * The host says whether a file is writable by opening it for writing, so the panel knows
 * before it draws anything. Where writing was not observed to work there is no editor,
 * no Save, and no toggle: the file is drawn as it always was — rendered, or as its own
 * characters through `FileView` — under the host's own sentence saying why it cannot be
 * changed here. An editor over a file Tervin cannot write is a capability claimed and
 * then withdrawn after somebody has typed into it.
 *
 * ## Nothing here can be shown in part
 *
 * Every refusal `fs_read_text` raises — too large, not UTF-8, not a file, outside the
 * project — arrives as the host's own sentence and is drawn as that sentence. None of
 * them is swallowed into an empty view, and the largest of them is the product's voice
 * exactly: *this panel opens at most N bytes and will not show part of a file as though
 * it were the whole of it*. The number is deliberately not repeated here — `MAX_TEXT_FILE`
 * in `commands.rs` carries it and the argument for it, and a figure quoted in a comment
 * is a figure that goes stale in silence when the constant moves, which is exactly what
 * happened to this paragraph. A refusal is also not a dead end — the panel offers the route
 * the file explorer has always offered, which is the path at the focused pane's prompt,
 * where `less` and `xxd` and an editor are all one command away.
 *
 * ## No HTML is produced anywhere on this path
 *
 * `lib/markdown.ts` parses to a tree of plain values and this file turns that tree
 * into React elements one node at a time. `dangerouslySetInnerHTML` is not used, and
 * there is no HTML string for it to be used with — a document that arrived with `git
 * clone` cannot introduce an element, because nothing here makes elements out of a
 * document's text. `<script>alert(1)</script>` in a file is twenty-four characters on
 * screen, which is what a viewer owes its reader and what a sanitiser would have
 * deleted without saying it had.
 *
 * ## A link is an action, never navigation
 *
 * No `<a href>` is rendered. That is deliberate twice over. This window holds the
 * workspace, so a navigation inside it is a bug however it was reached; and an href
 * that never exists cannot be the wrong href, which removes the class of mistake
 * rather than filtering instances of it. Every link is a control that asks the host
 * to do something: an `http(s)` or `mailto` URL goes to the system browser through
 * the same opener the terminal's links use, a path goes through `open_path`, which
 * decides against the project root, and a `.md` file opens here instead. A
 * destination `resolveTarget` refused is shown with the reason beside it — a link
 * that quietly stopped being a link would be exactly the silent-disabled-control this
 * project treats as a defect.
 *
 * ## A document's images are named, not fetched
 *
 * A document from a clone must not cause a request to somebody's server because
 * somebody opened it; a tracking pixel in a README would otherwise report every read.
 * The CSP would refuse the load anyway (`img-src 'self' data: blob:`), which is the
 * argument for doing it here rather than relying on it: a rule that fires invisibly
 * teaches nobody, and the alt text plus the source is more use than a broken frame.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import {
  inlineText,
  parseMarkdown,
  type MdBlock,
  type MdInline,
  type MdTarget,
} from "../lib/markdown";
import { diffLines } from "../lib/linediff";
import { FileView, isMarkdownPath } from "./FileView";
import { CodeEditor, modeFor, openFind } from "./CodeEditor";
import { FileCompare } from "./FileCompare";
import { useLanguageServer } from "./LanguageServer";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { copyPath } from "./FileExplorer";
import { BASES, DRAFTS, noteReal } from "./drafts";
import { CODE_BLOCK, CodeBlock, InFilePanel } from "./CodeBlock";
import { isSvgPath, Picture, pictureKind, PictureFile } from "./PictureFile";

/**
 * The measure, in characters.
 *
 * Prose set to the full width of an overlay is prose nobody finishes a paragraph of;
 * every typographic source puts the comfortable line somewhere between 45 and 75
 * characters. Code and tables are exempt below, because wrapping a command line to
 * make it prettier changes what it says.
 */
const MEASURE = "74ch";

/** A header or band row of the panel: one line, a rule beneath it. */
const BAND = "flex h-10 flex-none items-center gap-2.5 border-b px-4";
/** One line that gives way to the controls beside it rather than wrapping. */
const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";

/**
 * What each open file is called on its tab.
 *
 * The file's own name, and the directory above it as well where that name is not enough.
 * Two tabs both reading `mod.rs` are two tabs that say nothing, and this repository is
 * full of the case: ten crates, each with a `lib.rs`, and a `src/` under every one of
 * them. The parent is what tells them apart at the cost of one word.
 *
 * It is deliberately not the shortest unique suffix of the path, which is the clever
 * answer and is wrong here for two reasons: `crates/tervin-app/src/lib.rs` against
 * `crates/git-service/src/lib.rs` needs three segments to disambiguate and produces a tab
 * nobody can read at a glance, and the labels then change length as unrelated files are
 * opened and closed. One extra segment, applied to every colliding name at once so they
 * stay the same shape, and the whole path is in the `title` for the case this does not
 * settle.
 *
 * Returned positionally rather than as a map, because two entries can be the same string
 * even after this: `a/src/lib.rs` and `b/a/src/lib.rs` both come back as `src/lib.rs`.
 * That is a tab strip that has done what it can and a `title` that still separates them,
 * and it is a better answer than a label that grows without bound.
 */
export function openFileLabels(paths: string[]): string[] {
  const names = paths.map(basename);
  const seen = new Map<string, number>();
  for (const name of names) seen.set(name, (seen.get(name) ?? 0) + 1);
  return paths.map((path, i) => {
    const name = names[i]!;
    if ((seen.get(name) ?? 0) < 2) return name;
    const parent = basename(path.slice(0, path.length - name.length - 1));
    return parent === "" ? name : `${parent}/${name}`;
  });
}

/**
 * The text each open file was read as, by the path it was asked for.
 *
 * This is the `expected` the host is given twice: once at Save, where it decides whether
 * the write goes through, and once at `fs_watch_open`, where it is the baseline a change
 * is measured against. Both have to be the *same string*, which is why it is one map
 * rather than two pieces of component state — a save that compared against one version
 * while the watcher compared against another would report a conflict the save then
 * accepted, or the reverse.
 *
 * Outside React beside `DRAFTS` and for the same reason, with one addition: the panel
 * holds the read for the file that is *selected*, and the watch is over every file that
 * is open. A baseline that lived in component state would be lost for every tab but one,
 * so the panel could only ever watch the file you happen to be looking at — which is the
 * narrower thing, and not the thing that was asked for.
 *
 * An entry is written when a read lands, moved when a save succeeds and when a reload
 * takes the disk's version, and removed when the file closes.
 */
const BASELINES = new Map<string, string>();

/**
 * What the host is watching, as requested path → the resolved path it answered with.
 *
 * Both halves are needed and they are not always the same string. The panel, the tabs and
 * `DRAFTS` are keyed by the path that was *asked for*; every event the host sends names
 * the path it *resolved* to, after symlinks. A map keyed one way and read the other would
 * silently never match for a file reached through a link, which is the case a symlinked
 * `AGENTS.md` produces in half the repositories this is pointed at.
 *
 * Outside React because it is a registration with a process, not a rendering: two of
 * these must never exist for one file, and a `useState` that re-ran an effect would open
 * a second watch before closing the first.
 */
const WATCHED = new Map<string, string>();

/**
 * Re-register a watch against a version of the file the panel has just adopted.
 *
 * `OpenFiles::watch` replaces an entry rather than refusing a second one, so this is one
 * call and not a close followed by an open — which would leave a window in which the file
 * was not watched at all, exactly while somebody is deciding what to do about it having
 * changed.
 *
 * Silent on failure, and the reason is that the alternative is worse: the check at Save
 * compares the whole file byte for byte and is unaffected by anything here, so a watch
 * that could not be re-registered costs the early warning and nothing else — and a second
 * notice about a warning system, on top of the notice about the file, is noise over a
 * screen that is already asking for a decision.
 */
function rebaseline(requested: string, version: string) {
  if (!WATCHED.has(requested)) return;
  void api
    .fsWatchOpen(requested, version)
    .then((watched) => WATCHED.set(requested, watched.path))
    .catch(() => {});
}

/**
 * Saves that are out, by path. A file opened again meanwhile is read once its save has ended: a read
 * before that is about to be out of date, and the next edit would be measured against it.
 */
const SAVES = new Map<string, Promise<void>>();

/** Which of a markdown file's two renderings is on screen. */
type Mode = "edit" | "preview";

/**
 * How long nothing is typed before the file is saved by itself, where Settings says so.
 * Longer than a pause between words, and short enough that a build started after it has the edit.
 */
const AUTOSAVE_PAUSE = 1000;

/** A file with a source and a rendering of it: a document, or an SVG. */
const isDrawn = (path: string) => isMarkdownPath(path) || isSvgPath(path);

export function MarkdownView() {
  const s = useWorkspace();
  const path = s.markdownFile;
  /**
   * The host's answer, and the path it was an answer *to*.
   *
   * The pair, rather than the answer alone, and the second half is not bookkeeping. React
   * renders once with the new `path` before the effect below has run, so a component
   * holding only the file would spend that frame drawing the previous file's characters
   * under the new file's name — in an editor, which is worse than it sounds: a keystroke
   * landing in that frame is typed against a buffer nobody asked for, and `edit` writes
   * it into `DRAFTS` under whichever path is current by then. Openings are now fast
   * enough for that frame to be one frame, and a tab strip made them frequent.
   *
   * With the requested path beside it the question "is this answer about the file on
   * screen" has an answer that does not depend on when an effect ran, and `file` below is
   * null through the whole of the read rather than through the part of it after the
   * effect. `file.path` cannot do this job: it is the *resolved* path, after symlinks,
   * which is deliberately not always the path that was asked for.
   */
  const [read, setRead] = useState<{ requested: string; file: api.TextFile } | null>(null);
  const file = read !== null && read.requested === path ? read.file : null;
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Documents opened from a link in another one, so Back means something. */
  const [history, setHistory] = useState<string[]>([]);
  /** The edit, or null when the buffer is exactly what the file holds. */
  const [draft, setDraft] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("preview");
  const [saving, setSaving] = useState(false);
  /** The path a save is out for, for `edit`, which has to know it between two renders. */
  const savingPath = useRef<string | null>(null);
  /** The save that waits for a formatter. Dropped with the edit it is about. */
  const waiting = useRef<object | null>(null);
  /** Whether *Discard the edit* has been armed. Never armed across a file change. */
  const [discarding, setDiscarding] = useState(false);
  /**
   * Open files the host has reported changed, keyed by the path they were asked for.
   *
   * Every open file, not only the one on screen: a tab you are not looking at can be
   * rewritten too, and finding that out when you click it is finding out too late to
   * matter less. An entry arrives on `differs` or `gone` and is removed on `as_opened`,
   * which is a change that was *undone* — a `git checkout` over an agent's work looks
   * exactly like that from here, and a warning that could be raised and never cleared is
   * a warning that outlives the thing it was about.
   */
  const [changes, setChanges] = useState<Record<string, api.OpenFileChanged>>({});
  /**
   * Why a watch was not established, by path.
   *
   * Kept and drawn rather than swallowed. `WatchedFile.watching` can be false — the host
   * is at its limit, the file could not be read — and what a false costs is the early
   * warning and nothing else, because the check at Save is unchanged. That is a sentence
   * the reader is owed before they spend ten minutes typing, not after.
   */
  const [unwatched, setUnwatched] = useState<Record<string, string>>({});
  /**
   * The file on disk, fetched after a conflict so the reader can be shown what changed.
   *
   * Tagged with the path, like `read`, because it is fetched asynchronously and the
   * reader can change tabs while it is in flight. A comparison drawn from another file's
   * bytes would be the most confidently wrong thing on this screen.
   */
  const [theirs, setTheirs] = useState<{ requested: string; text: string; about: api.OpenFileChanged } | null>(null);
  /** Whether the two versions are on screen side by side. */
  const [comparing, setComparing] = useState(false);
  /** Whether *Take theirs* has been armed. It is the branch that drops the edit. */
  const [taking, setTaking] = useState(false);
  /**
   * The file the panel last reloaded by itself, so it can say that it did.
   *
   * "Quietly" is not "silently". A reader whose file changed out from under them has to
   * be able to tell that from having misread it, and the difference between the two is
   * one line. It goes when the reader types, when they change tabs, and when they save —
   * every one of which is them acting on the file they can now see.
   */
  const [reloaded, setReloaded] = useState<string | null>(null);
  /** What the last save by itself did not do, for the file it was. An empty text is a whole save. */
  const [autosaved, setAutosaved] = useState<{ path: string; unformatted: string } | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);

  const close = () => s.setMarkdownFile(null);

  useEffect(() => {
    if (path === null) return;
    let current = true;
    setRead(null);
    setRefusal(null);
    // An armed destructive control must not survive the file it was armed over. Two
    // presses in the same place would otherwise discard an edit to a file nobody had
    // pressed anything about.
    setDiscarding(false);

    const kept = DRAFTS.get(path) ?? null;
    setDraft(kept);
    // The mode a file opens in. A kept edit opens in Edit, whatever kind of file it is:
    // landing in Preview over unsaved work would hide the thing the panel just went out
    // of its way to keep, and the reader would have to find it. A file with no source
    // and rendering to choose between has one mode and this is that mode's name.
    setMode(kept !== null || !isDrawn(path) ? "edit" : "preview");

    // An armed *Take theirs* and a fetched copy of somebody else's version are both
    // about the file that was on screen a moment ago, and neither means anything about
    // this one.
    setTaking(false);
    setComparing(false);
    // The reload line belongs to the file it was about. Carried across a tab change it
    // would claim that *this* file was reloaded, which is a claim about somebody's file
    // that nothing checked.
    setReloaded(null);
    setTheirs(null);
    setAutosaved(null);
    // Not text, so there is nothing to edit and nothing to watch: `PictureFile` reads it. An edit
    // that was kept is text, whatever the file was renamed to.
    if (kept === null && pictureKind(path) !== null) return;

    const out = SAVES.get(path);
    (out ? out.then(() => api.fsReadText(path)) : api.fsReadText(path))
      .then((answer) => {
        if (!current) return;
        if (out) setDraft(DRAFTS.get(path) ?? null);
        // Before the state, because the watch effect reads this map and a baseline that
        // arrived after the render it belongs to would leave the file unwatched until
        // something else re-rendered the panel.
        BASELINES.set(path, answer.text);
        noteReal(path, answer.path);
        setRead({ requested: path, file: answer });
        // A new document starts at its own top, not where the last one was left.
        scroller.current?.scrollTo({ top: 0 });
      })
      .catch((e) => {
        if (!current) return;
        // Answered here rather than on the rail: every refusal this command raises —
        // too large, not text, outside the project — is about the file that was asked
        // for, and the panel showing it is where that sentence belongs.
        setRefusal(describeError(e));
      });
    return () => {
      current = false;
    };
  }, [path]);

  /** The line this file was opened at. Its number is one of the source's, so a document opens in Edit. */
  const at = s.markdownLine?.path === path ? s.markdownLine : null;
  useEffect(() => {
    if (at) setMode("edit");
  }, [at]);

  /**
   * Watch exactly the files that are open, and nothing else.
   *
   * **The narrowness is the whole design and it is written in three places.**
   * `FileExplorer.tsx` records that there is no file watching, because a watcher on a
   * repository makes the *tree* move while you read it and costs something permanently
   * for a panel you look at occasionally. That decision is about the tree and it stands.
   * This is the other thing: the two or three files that are open in an editor, stat-ed
   * by the host every 400 ms, registered one at a time by name. Nothing here walks a
   * directory, nothing here is recursive, and the only thing on screen it can move is a
   * line about a file you already have open. `crates/tervin-app/src/open_files.rs` makes
   * the same argument from the other end.
   *
   * A file joins the set when its first read lands — before that there is no baseline to
   * measure a change against, and the host refuses to invent one by reading the file
   * itself, because a read taken at registration would quietly adopt whatever an agent
   * had already written. It leaves when its tab closes, and the whole set leaves when the
   * panel does: the cleanup below is what makes "open" mean *on screen* rather than
   * *opened at some point*.
   *
   * Registrations are `void`ed rather than awaited. Each is independent, the effect must
   * not hold a render, and the failure that matters — a watch the host would not
   * establish — comes back as `watching: false` with a sentence rather than as a
   * rejection.
   */
  useEffect(() => {
    for (const open of s.openFiles) {
      const baseline = BASELINES.get(open);
      if (baseline === undefined || WATCHED.has(open)) continue;
      // Claimed before the call resolves, so a second render cannot open a second watch
      // on the same file while the first is in flight. The value is replaced with the
      // resolved path the host answers with.
      WATCHED.set(open, open);
      void api
        .fsWatchOpen(open, baseline)
        .then((watched) => {
          WATCHED.set(open, watched.path);
          setUnwatched((prev) => {
            const next = { ...prev };
            if (watched.watching) delete next[open];
            else if (watched.not_watching !== null) next[open] = watched.not_watching;
            return next;
          });
          // The host answers what the file already was, which closes the race between the
          // panel's read and this registration: a file rewritten in that gap is reported
          // now rather than waited for, and it is the same shape as a poll's event so it
          // goes through the same arm.
          if (watched.state === "differs" || watched.state === "gone") {
            setChanges((prev) => ({
              ...prev,
              [open]: {
                path: watched.path,
                state: watched.state!,
                bytes: null,
                ts: new Date().toISOString(),
                // Nothing is known about who did this, and the host says so in its own
                // words rather than this composing a weaker sentence of its own.
                attribution: { confidence: "unattributed", threads: [], sentence: "" },
              },
            }));
          }
        })
        .catch((e) => {
          WATCHED.delete(open);
          setUnwatched((prev) => ({ ...prev, [open]: describeError(e) }));
        });
    }
    for (const [requested] of WATCHED) {
      if (s.openFiles.includes(requested)) continue;
      WATCHED.delete(requested);
      BASELINES.delete(requested);
      // Swallowed, and it is the one call here whose failure genuinely does not matter:
      // the registration is already gone from this side, and a host that could not
      // unregister it will stat a file nobody has open until the panel closes, which is
      // a cost and not a wrong answer.
      void api.fsWatchClose(requested).catch(() => {});
    }
  }, [s.openFiles, read]);

  // The panel going away takes every watch with it. Without this the host would go on
  // stat-ing files nobody has on screen, which is the exact cost the explorer's refusal
  // to watch the tree exists to avoid — arrived at from the other direction.
  useEffect(() => {
    return () => {
      for (const [requested] of WATCHED) void api.fsWatchClose(requested).catch(() => {});
      WATCHED.clear();
      BASELINES.clear();
    };
  }, []);

  /**
   * One open file moved on disk.
   *
   * The event names the *resolved* path, and everything else here is keyed by the path
   * that was asked for, so it is translated through `WATCHED` on the way in. An event
   * about a path nothing here recognises is dropped rather than shown: it can only be a
   * file this panel has just closed, and a warning about a file that is not open is a
   * warning nobody can act on.
   */
  useEffect(() => {
    let live = true;
    let release: (() => void) | null = null;
    void api
      .on<api.OpenFileChanged>(api.FILE_CHANGED_EVENT, (moved) => {
        let requested: string | null = null;
        for (const [asked, resolved] of WATCHED) {
          if (resolved === moved.path) requested = asked;
        }
        if (requested === null) return;
        const key = requested;
        setChanges((prev) => {
          if (moved.state === "as_opened") {
            const next = { ...prev };
            delete next[key];
            return next;
          }
          return { ...prev, [key]: moved };
        });
      })
      .then((off) => {
        if (live) release = off;
        else off();
      });
    return () => {
      live = false;
      release?.();
    };
  }, []);

  /** What the host says happened to the file that is on screen, if anything did. */
  const change = path === null ? undefined : changes[path];
  // A change that was undone takes its comparison and its question with it.
  const settled = change === undefined;
  useEffect(() => {
    if (!settled) return;
    setComparing(false);
    setTaking(false);
    setTheirs(null);
  }, [settled]);
  /** Whether the buffer holds work the reader has not written. */
  const edited = draft !== null;

  /**
   * A file that changed underneath: taken quietly when nothing would be lost, put to the
   * reader when something would.
   *
   * **Clean buffer, so nothing to lose: the new version is loaded and the reader stays
   * where they were.** Asking somebody whether they want the file they are reading to be
   * the file that is on disk is asking a question with one answer, and the alternative —
   * leaving a stale copy on screen with a notice over it — is a panel showing something
   * that is not true about a file it is about to let you edit. `CodeEditor` keeps the
   * line number across the swap, so the position survives an agent inserting above it.
   *
   * **Dirty buffer: nothing is loaded and nothing is decided.** The disk's version is
   * fetched, because the reader cannot choose between two things they have only been told
   * about, and then the panel waits. Both versions exist, one press takes either, and no
   * press merges them — a merge is a claim that two edits compose, which is a claim
   * nothing here has checked.
   *
   * A file that is `gone` gets neither arm. There is nothing to load and nothing to
   * compare against, so what is drawn is the fact, and the edit stays exactly where it is.
   */
  useEffect(() => {
    if (path === null || change === undefined || change.state !== "differs") return;
    let current = true;

    // `DRAFTS` rather than the `edited` state, and the difference is a frame. React
    // renders once with a new `path` before the load effect has put that file's kept
    // edit into `draft`, so on that frame `edited` is the *previous* file's answer — and
    // for a tab switched away from and back to, that answer is "clean", which sends the
    // dirty case down the quiet-reload arm and takes the warning off a file that still
    // has unsaved work in it. The map is written synchronously by `edit` and is the
    // authority; `edited` stays in the dependencies so this re-runs when it settles.
    if (DRAFTS.has(path)) {
      // Already fetched for this file. The band's numbers come from this copy, so
      // re-fetching on every render would re-diff on every render as well.
      if (theirs?.about === change) return;
      api
        .fsReadText(path)
        .then((answer) => {
          if (current) setTheirs({ requested: path, text: answer.text, about: change });
        })
        .catch(() => {
          // Deliberately silent, and it is the one place in this file that is. The band
          // is already on screen saying the file changed; a second sentence saying Tervin
          // could not then read it would be true and would not help, and the reader's own
          // edit is untouched either way. What it costs is Compare and Take theirs, both
          // of which stay absent below rather than being drawn over nothing.
        });
      return () => {
        current = false;
      };
    }

    api
      .fsReadText(path)
      .then((answer) => {
        if (!current) return;
        BASELINES.set(path, answer.text);
        setRead({ requested: path, file: answer });
        setReloaded(path);
        setChanges((prev) => {
          const next = { ...prev };
          delete next[path];
          return next;
        });
        // The watcher's baseline has to move with the panel's, or the next tick reports
        // this same change again and every one after it — the file on disk is no longer
        // the text the watch was registered against.
        rebaseline(path, answer.text);
      })
      .catch(() => {
        // Same silence, same reason: the notice is already up and the buffer is untouched.
      });
    return () => {
      current = false;
    };
  }, [path, change, edited, theirs]);

  /** Move to another document, remembering where we were. */
  const navigate = useCallback(
    (next: string) => {
      if (path !== null) setHistory((prev) => [...prev, path]);
      s.setMarkdownFile(next);
    },
    [path, s],
  );

  const back = () => {
    const previous = history[history.length - 1];
    if (previous === undefined) return;
    setHistory((prev) => prev.slice(0, -1));
    s.setMarkdownFile(previous);
  };

  const follow = useCallback(
    (target: MdTarget) => {
      if (path === null) return;
      void followTarget(target, path, {
        notice: (message) => useWorkspace.getState().pushNotice(message),
        open: navigate,
        scrollTo: (id) => {
          const element = scroller.current?.querySelector(`[data-md-anchor="${cssEscape(id)}"]`);
          element?.scrollIntoView({ block: "start" });
        },
      });
    },
    [navigate, path],
  );

  /**
   * Take a keystroke, and keep it.
   *
   * A buffer that has come back to matching the file is not an edit, so its entry goes
   * rather than lingering as an "unsaved" claim about a file that already holds this —
   * which would leave Save enabled over a write with nothing in it and *Discard the
   * edit* offering to throw away an edit that no longer exists.
   */
  function edit(next: string) {
    if (path === null || file === null) return;
    // The reader is now acting on what is in front of them, so the line saying the panel
    // reloaded it has done its job.
    if (reloaded === path) setReloaded(null);
    // While a save is out, what the file is about to hold is not `file.text`: an undo back to
    // that is an edit to what the save writes.
    if (next === file.text && savingPath.current !== path) {
      DRAFTS.delete(path);
      setDraft(null);
      return;
    }
    if (!DRAFTS.has(path)) BASES.set(path, file.text);
    DRAFTS.set(path, next);
    setDraft(next);
  }

  /**
   * Adopt a version of the file as the one everything is measured against.
   *
   * Three things read a baseline and all three have to move together: `BASELINES`, which
   * is what the next Save sends as `expected`; the host's watcher, which is what decides
   * whether a later change is a change; and `read`, which is what `edit` compares a
   * keystroke against to decide whether the buffer is still an edit. Moving one and not
   * the others produces the two failures worth naming — a save refused as a conflict the
   * panel already resolved, and a watcher that reports the same change on every tick
   * because the file no longer matches a baseline nothing updated.
   *
   * The draft is deliberately untouched. Which version of the *file* is underneath an
   * edit and whether the edit survives are two questions, and the callers below answer
   * them separately.
   */
  function adopt(target: string, version: string) {
    if (file === null) return;
    BASELINES.set(target, version);
    setRead({
      requested: target,
      // The byte count is recomputed rather than carried: it is drawn beside the name,
      // and a length from the previous version would be a number about a file that is no
      // longer there. `TextEncoder` counts what the host counts, which is bytes and not
      // UTF-16 code units — the two disagree on every non-ASCII character.
      file: { ...file, text: version, bytes: new TextEncoder().encode(version).length },
    });
    rebaseline(target, version);
    setChanges((prev) => {
      const next = { ...prev };
      delete next[target];
      return next;
    });
    setComparing(false);
    setTaking(false);
    setTheirs(null);
  }

  /**
   * Write the buffer back, and say what was written and where.
   *
   * A save is consequential twice over — it replaces somebody's file, and the thing it
   * replaces it with came out of a box in a panel — so it is a press unless Settings says
   * otherwise, and it reports rather than succeeding quietly. The notice names
   * the resolved path the host wrote to, which is not always the path that was clicked:
   * a symlinked document is written through to its destination and that is the file that
   * changed.
   *
   * **A failed save keeps the buffer.** `draft` is cleared in the success arm only, so a
   * refusal — the file changed underneath, it stopped being writable, it is no longer a
   * file — leaves the text exactly where it was and puts the host's sentence on the
   * rail. Losing an edit to a failed write is the one outcome this panel may not have.
   *
   * `pressed` is false for a save after a pause, which says what it did beside the file
   * rather than in a notice every few seconds. What let it start has to be true still when the
   * formatter has answered; a press stands, whatever is on screen by then.
   */
  async function save(pressed: boolean) {
    if (path === null || file === null || draft === null || savingPath.current !== null) return;
    // The panel can be on another file by the time this answers.
    const shown = () => useWorkspace.getState().markdownFile === path;
    savingPath.current = path;
    setSaving(true);
    let over = () => {};
    SAVES.set(path, new Promise((done) => (over = done)));
    const ended = () => {
      savingPath.current = null;
      SAVES.delete(path);
      over();
      setSaving(false);
    };
    let text = draft;
    let unformatted = "";
    if (s.appearance.formatOnSave) {
      const mine = (waiting.current = {});
      const why = await language.format(draft);
      const now = DRAFTS.get(path);
      // Discarded, or moved to another name, while it was being formatted. A new edit made since is
      // not the one that was to be saved.
      if (waiting.current !== mine || now === undefined || (!pressed && mayAutosave.current !== path)) {
        ended();
        return;
      }
      waiting.current = null;
      if (why === null) text = now;
      else unformatted = t("viewer.save.unformatted", { why });
    }
    // The editor holds every line end as one character. A file whose line ends are all CRLF keeps them.
    const typed = text;
    if (/\r\n/.test(file.text) && !/(^|[^\r])\n/.test(file.text)) text = text.replace(/\r?\n/g, "\r\n");
    api
      .fsWriteText(path, file.text, text)
      .then((written) => {
        // The file now holds what the buffer does, so the buffer stops being an edit and
        // the base it is compared against moves with it. Without the second half, the
        // next save would send a stale `expected` and be refused as a file that changed
        // on disk — by this panel's own write.
        //
        // Only what was saved: `:w` leaves the hands on the keys, and a character typed while
        // the write was on its way is an edit to what it wrote.
        if (DRAFTS.get(path) === typed) DRAFTS.delete(path);
        if (shown()) {
          setDraft(DRAFTS.get(path) ?? null);
          setRead({ requested: path, file: { ...file, path: written.path, bytes: written.bytes, text } });
        }
        // The third reader of the baseline. `fs_write_text` already moved the host's —
        // `save_project_text` calls `note_written` for exactly this reason, so that
        // Tervin's own save is not the next thing the watcher reports — and this is the
        // panel's copy of the same fact, which the next Save sends as `expected`.
        BASELINES.set(path, text);
        if (DRAFTS.has(path)) BASES.set(path, text);
        else BASES.delete(path);
        setReloaded(null);
        setAutosaved(pressed ? null : { path, unformatted });
        if (shown()) language.saved(text);
        if (pressed) {
          s.pushNotice(`Saved ${written.bytes.toLocaleString()} bytes to ${written.path}. ${unformatted}`.trimEnd());
        }
      })
      .catch((e) => {
        s.pushNotice(describeError(e));
        // Not tried again by itself: whatever refused it is the person's to read first.
        BASES.delete(path);
        // Where the file did not change, a buffer that came back to it is no edit after all.
        if ((e as { code?: unknown }).code === "changed_on_disk" || DRAFTS.get(path) !== file.text) return;
        DRAFTS.delete(path);
        if (shown()) setDraft(null);
      })
      .finally(ended);
  }

  const language = useLanguageServer({
    // A document has no language server, and a file that cannot be written has no editor.
    path: file !== null && file.not_writable === null && path !== null && !isMarkdownPath(path) ? path : null,
    text: draft ?? file?.text ?? "",
    open: (target, line) => {
      if (path === null) return;
      // The host names the file itself, and this one may have been opened through a link.
      const to = target === file?.path ? path : target;
      if (to !== path) setHistory((prev) => [...prev, path]);
      s.setMarkdownFile(to, line);
    },
    // Not from a file, whichever file it is about.
    draw: (blocks) => (
      <InFilePanel value={null}>
        <MarkdownBlocks blocks={blocks} onFollow={follow} />
      </InFilePanel>
    ),
  });

  /** An edit that began on another version of the file than the disk holds, or whose save was refused. */
  const held = edited && path !== null && file !== null && BASES.get(path) !== file.text;
  const saveNow = useRef(save);
  saveNow.current = save;
  // Counted again from every keystroke. Never over a question: a file that changed on disk, or a
  // Discard that is armed, waits for the person.
  const allowed =
    s.appearance.fileAutosave &&
    edited &&
    file !== null &&
    file.not_writable === null &&
    !held &&
    !discarding &&
    change === undefined;
  /** The file that may be saved by itself, for a save that waited. None once the panel is gone. */
  const mayAutosave = useRef<string | null>(null);
  mayAutosave.current = allowed ? path : null;
  useEffect(
    () => () => {
      mayAutosave.current = null;
    },
    [],
  );
  const autosaves = allowed && !saving;
  useEffect(() => {
    if (!autosaves) return;
    const wait = setTimeout(() => void saveNow.current(false), AUTOSAVE_PAUSE);
    return () => clearTimeout(wait);
  }, [autosaves, draft, path]);

  if (path === null) return null;
  const kind = edited ? null : pictureKind(path);
  const svg = isSvgPath(path);
  // Which of the two renderings this file gets, decided once and read four times below.
  // The parse is the markdown arm's alone: running it over a lock file to throw the
  // result away would be work done to answer a question already answered by the name.
  // Whether there is an editor at all, which is the host's answer and not this panel's:
  // `not_writable` is null only where a write handle actually opened. See `api.ts`.
  const editable = file !== null && file.not_writable === null;
  // A document that cannot be edited and was opened at a line is drawn as its own lines: a
  // rendering has none to go to.
  const rendered = isDrawn(path) && !(at && file !== null && !editable);
  // What is on screen and what a save would write — the same string, which is what makes
  // Preview a preview of the edit rather than of the file it came from. A reader
  // checking a table they have just rewritten is checking their own version of it.
  const text = draft ?? file?.text ?? "";
  const blocks = file && rendered && !svg ? parseMarkdown(text) : [];
  // Nothing to draw, which is now a claim about the *rendering* rather than about the
  // file. In Edit there is always a box, and an empty box holding an empty file is
  // legible; it is Preview over a document that parsed to no blocks, and a file with no
  // characters that cannot be edited, that would otherwise be a blank panel.
  const showing = editable && (!rendered || mode === "edit") ? "editor" : "reading";
  // Which grammar the editor will parse this file with, or null where none does. Asked
  // here as well as inside `CodeEditor` because the label and the footer are this
  // panel's and the parse is the editor's, and both have to be answering about the same
  // file — `modeFor` is a pure function of the path, so the two calls cannot disagree.
  const grammar = modeFor(path);
  const labels = openFileLabels(s.openFiles);
  const nothingToShow =
    file !== null && showing === "reading" && (rendered && !svg ? blocks.length === 0 : text === "");
  // Open files that moved and are not the one on screen. Sorted by the order they are
  // open in rather than by when they changed, so the sentence reads in the same order as
  // the tabs it is about.
  const othersChanged = s.openFiles.filter((open) => open !== path && changes[open] !== undefined);
  // What the two versions differ by, from the alignment that is actually drawn below —
  // the same call, so the count in the sentence and the rows in the comparison cannot
  // disagree. Zero when there is nothing to compare against yet.
  const compared =
    theirs !== null && theirs.requested === path ? diffLines(text, theirs.text) : null;
  const counts = { added: compared?.added ?? 0, removed: compared?.removed ?? 0 };

  return (
    <div
      className="tv fixed inset-0 z-[160] grid place-items-start justify-center bg-scrim pt-[8vh]"
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${basename(path)}`}
      data-testid="markdown-view"
      onClick={close}
    >
      <div
        className="tv flex max-h-[80vh] w-[min(860px,94vw)] min-w-0 flex-col overflow-hidden rounded-xl bg-popover text-sm text-popover-foreground ring-1 ring-foreground/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={BAND}>
          {/* Which of the two the reader is looking at, said rather than left to be
              inferred from whether the type has serifs. "Document" is a rendering and
              the file behind it is not on screen; "File" is the file. */}
          <span className="text-xs font-medium text-muted-foreground">{t(kind !== null || svg ? "viewer.picture" : rendered ? "viewer.document" : "viewer.file")}</span>
          <span className={cn(CLIP, "flex-1 text-xs text-muted-foreground")} title={file?.path ?? path}>
            {basename(path)}
            {file && t("viewer.bytes", { n: file.bytes.toLocaleString() })}
          </span>
          {history.length > 0 && (
            <Button size="xs" variant="ghost" data-testid="markdown-back" onClick={back}>
              {t("viewer.back")}
            </Button>
          )}
          {/* Close, with an unsaved edit on screen, is safe by construction rather than
              by a question: the edit is in `DRAFTS` and comes back with the file. So
              there is no confirmation here and the label does not change — a control
              that sometimes asks is one people learn to dismiss. */}
          <Button size="xs" variant="ghost" data-testid="markdown-close" onClick={close}>
            {t("viewer.closeAll", { n: s.openFiles.length })}
          </Button>
        </div>

        {/* The tabs, and only where there is more than one. A single tab is a second
            label for the file the header already names, and a strip that appears the
            moment a second file is opened is a strip whose existence means something.

            `.nav-item` rather than a shape of its own: this is one-of-many navigation
            with a 2px accent edge on the current one, which is what that class is and
            what `accent.test.ts` has already enumerated the edge as. The pair
            `aria-selected` and `aria-current` is the Settings rail's verbatim, and its
            comment is the reason — `aria-selected` is what the edge is drawn from and
            what a test reads, and it is dropped by assistive technology on a button, so
            `aria-current` is the half that is announced. */}
        {s.openFiles.length > 1 && (
          <nav
            className={cn(BAND, "gap-0 overflow-x-auto")}
            data-testid="file-tabs"
            aria-label={t("viewer.tabs.label")}
            // The strip scrolls rather than wrapping or shrinking its labels: a second
            // row of tabs would move the file under it every time one opened, and a
            // truncated name in a strip whose whole job is telling two files apart is
            // the one thing it may not do.
          >
            {s.openFiles.map((open, i) => (
              <span key={open} className="flex flex-none items-center">
                <button
                  className="h-8 flex-none border-b-2 border-transparent px-3 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-selected:border-primary aria-selected:text-foreground"
                  data-testid="file-tab"
                  aria-selected={open === path}
                  aria-current={open === path ? "page" : undefined}
                  title={open}
                  onClick={() => s.setMarkdownFile(open)}
                >
                  {labels[i]}
                </button>
                {/* Every tab wears its cross, unlike the window's tab strip, which shows
                    one on hover and on the selected tab. Two differences decide it: this
                    strip is short, so a row of crosses is two or three rather than twenty;
                    and closing a file here throws nothing away — the edit is in `DRAFTS`
                    and the file is on disk — where closing a window tab kills the shells
                    in it. A cross that costs nothing does not need to be hidden until you
                    have found it. */}
                <Button
                  size="xs"
                  variant="ghost"
                  data-testid="file-tab-close"
                  aria-label={t("viewer.tabs.close", { name: labels[i]! })}
                  title={t("viewer.tabs.close", { name: labels[i]! })}
                  onClick={() => s.closeFile(open)}
                >
                  ✕
                </Button>
              </span>
            ))}
          </nav>
        )}

        {/* The file changed underneath, and the reader has to decide. Its own band above
            the controls, because it is a question rather than a control: the row below
            says where the edit stands and offers Save, and folding "which of these two
            versions survives" into it would put the answer to a question beside the
            controls that assume it has been answered.

            Drawn only for a dirty buffer. A clean one has already been reloaded — the
            effect above does it without asking, because a question with one answer is not
            a question — and says so in the state row instead. */}
        {change !== undefined && edited && (
          <div className={BAND} data-testid="file-conflict">
            <span className="min-w-0 flex-1 text-xs text-foreground" data-testid="file-conflict-what">
              {change.state === "gone" ? t("viewer.changed.gone") : t("viewer.changed.conflict")}
              {/* The host's own sentence about who did it, verbatim and only where there
                  is one. It is already calibrated — "is the only Thread working in it"
                  and "may have changed it" are the same facts at two strengths — and an
                  unattributed change comes back with nothing, because a `git checkout` in
                  a pane looks exactly like an agent from here. */}
              {change.attribution.sentence !== "" && ` ${change.attribution.sentence}`}
              {/* What changed, in the only terms this panel can honestly put it: a count
                  from the alignment it actually computed. Absent until the disk's version
                  has been read, and absent for a file that is gone, which has no version
                  to count against. */}
              {theirs !== null && theirs.requested === path && change.state === "differs" && (
                <> {t("viewer.changed.counts", counts)}</>
              )}
            </span>

            {taking ? (
              <>
                <span className={cn(CLIP, "text-xs text-foreground")} data-testid="file-take-ask">
                  {t("viewer.takeTheirs.ask")}
                </span>
                <Button
                  size="xs"
                  variant="destructive"
                  data-testid="file-take-confirm"
                  onClick={() => {
                    if (path === null || theirs === null) return;
                    DRAFTS.delete(path);
                    setDraft(null);
                    adopt(path, theirs.text);
                  }}
                >
                  {t("viewer.takeTheirs.confirm")}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="file-take-cancel"
                  onClick={() => setTaking(false)}
                >
                  {t("viewer.takeTheirs.cancel")}
                </Button>
              </>
            ) : (
              // Every control here needs the disk's version in hand, and a file that is
              // gone has none. So the band for that case is the sentence and nothing
              // else: there is no version to take, nothing to compare against, and the
              // edit is already kept.
              theirs !== null &&
              theirs.requested === path &&
              change.state === "differs" && (
                <>
                  <Button
                    size="xs"
                    variant="outline"
                    data-testid="file-keep-mine"
                    title={t("viewer.keepMine.why")}
                    onClick={() => path !== null && adopt(path, theirs.text)}
                  >
                    {t("viewer.keepMine")}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    data-testid="file-take-theirs"
                    title={t("viewer.takeTheirs.why")}
                    onClick={() => setTaking(true)}
                  >
                    {t("viewer.takeTheirs")}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    data-testid="file-compare"
                    title={t("viewer.compare.why")}
                    aria-pressed={comparing}
                    onClick={() => setComparing((was) => !was)}
                  >
                    {comparing ? t("viewer.compare.close") : t("viewer.compare")}
                  </Button>
                </>
              )
            )}
          </div>
        )}

        {/* A save by itself that did not happen, or did not do all of it. Wrapped, because a
            sentence with its end cut off is the part that says what to do. */}
        {(() => {
          const why = !edited
            ? autosaved?.path === path && autosaved.unformatted
            : s.appearance.fileAutosave && (held || change !== undefined) && t("viewer.autosave.held");
          return why ? (
            <div className="flex-none border-b px-4 py-2 text-xs text-foreground" role="status" data-testid="file-autosave">
              {why}
            </div>
          ) : null;
        })()}

        {/* A file the host could not watch, said before the reader spends ten minutes
            typing rather than after. `watching: false` is not an error and is not a
            reason to close anything: the check at Save compares the whole file and still
            refuses to write over somebody else's edit, so what is lost is the early
            warning. Saying so is the honesty rule at its plainest — the panel has a
            capability for this file and does not have it for that one. */}
        {path !== null && unwatched[path] !== undefined && (
          <div className={BAND} data-testid="file-not-watched">
            <span className={cn(CLIP, "flex-1 text-xs text-muted-foreground")}>
              {t("viewer.changed.notWatched", { reason: unwatched[path]! })}
            </span>
          </div>
        )}

        {/* Files that changed while you were looking at something else. Named rather than
            marked on their tabs: a coloured tab is a state said in colour alone, and the
            names are what tell somebody whether to go and look. */}
        {othersChanged.length > 0 && (
          <div className={BAND} data-testid="file-others-changed">
            <span className={cn(CLIP, "flex-1 text-xs text-foreground")}>
              {t("viewer.changed.others", {
                n: othersChanged.length,
                names: othersChanged.map(basename).join(", "),
              })}
            </span>
          </div>
        )}

        {/* The editing row, and it exists only once the host has answered: before that
            there is no file, no writability and nothing true to put in it. A second
            `.panel-header` rather than more controls crowded into the first, which is
            already carrying the name, the size, Back and Close — and the row has a
            sentence in it as well as buttons, which the header has no width for. */}
        {file !== null && refusal === null && (
          <div className={BAND} data-testid="file-controls">
            {/* Two modes, drawn only where there are two. A source file has no rendering
                to switch to, so it gets no toggle at all rather than a Preview that is
                grey and unexplained. Accent on the pressed one, `aria-pressed` for
                anything that cannot see it — the pair `SearchOverlay` uses. */}
            {editable && rendered && (
              <div className="flex min-w-0 items-center gap-2" role="group" aria-label={t("viewer.mode.label")}>
                {/* Written out twice rather than mapped over the two names, and neither
                    the labels nor the colours are lifted into a constant. Both are read
                    by scans that see source rather than a running interface:
                    `empty.dom.test.tsx` strips balanced braces out of a `<button>`
                    before looking for the control a sentence names, so a mapped label
                    would be no label at all — and `design/components.test.ts` takes its
                    census of pressed controls off the accent pair *in the opening tag*,
                    so a shared style object would file this pair under "draws no accent
                    outline", which is the opposite of what it does. */}
                <Button
                  size="xs"
                  variant="outline"
                  className="text-muted-foreground aria-pressed:border-primary aria-pressed:text-primary"
                  data-testid="file-mode-edit"
                  aria-pressed={mode === "edit"}
                  title={t("viewer.mode.edit.why")}
                  onClick={() => setMode("edit")}
                >
                  {t("viewer.mode.edit")}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="text-muted-foreground aria-pressed:border-primary aria-pressed:text-primary"
                  data-testid="file-mode-preview"
                  aria-pressed={mode === "preview"}
                  title={t("viewer.mode.preview.why")}
                  onClick={() => setMode("preview")}
                >
                  {t("viewer.mode.preview")}
                </Button>
              </div>
            )}

            {/* What this file is being parsed as, said rather than left to be inferred
                from whether anything on screen is coloured. A file with no mode is the
                case this exists for: an uncoloured Dockerfile and an uncoloured `.rs`
                that failed to load its grammar look identical, and one of those is
                Tervin working and the other is not. The language's own name, untranslated
                — `Rust` is `Rust` in every locale — and the sentence that says where the
                choice came from is in the `title`. */}
            {showing === "editor" && (
              <span
                className="text-xs text-muted-foreground"
                data-testid="file-language"
                title={
                  grammar
                    ? t("viewer.language.why", { name: grammar.name })
                    : t("viewer.language.none.why")
                }
              >
                {grammar ? grammar.name : t("viewer.language.none")}
              </span>
            )}

            {discarding ? (
              <>
                {/* The rollback path, said because there is not one. An unwritten edit is
                    in no file and in no git object, so nothing in Tervin and nothing
                    outside it brings it back — and a confirmation that does not say that
                    is asking about a reversible action. Review's revert arms the
                    same way and for the same reason. */}
                <span className={cn(CLIP, "flex-1 text-xs text-foreground")}>
                  {t("viewer.discard.ask")}
                </span>
                <Button
                  size="xs"
                  variant="destructive"
                  data-testid="file-discard-confirm"
                  onClick={() => {
                    waiting.current = null;
                    DRAFTS.delete(path);
                    BASES.delete(path);
                    setDraft(null);
                    setDiscarding(false);
                  }}
                >
                  {t("viewer.discard.confirm")}
                </Button>
                {/* The way back out of an armed control. Without it the only escape from
                    having pressed *Discard the edit* by mistake is to press the
                    destructive button beside it — which is the dead end `ThemeEditor`
                    records. "Keep it" rather than "Cancel", because Cancel next to
                    Close would be two words for two different retreats. */}
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="file-discard-cancel"
                  onClick={() => setDiscarding(false)}
                >
                  {t("viewer.discard.cancel")}
                </Button>
              </>
            ) : (
              <>
                {/* Where the edit stands, in words, beside the control rather than only
                    inside its `title`: DESIGN.md's Interaction section records that a
                    browser is not obliged to open a tooltip over a `disabled` element and
                    that nobody has checked whether this webview does. So the reason Save
                    is dim is on screen either way. */}
                <span className={cn(CLIP, "flex-1 text-xs text-muted-foreground")} data-testid="file-state">
                  {!editable
                    ? // The host's own sentence, verbatim — it is the only thing in the
                      // exchange that knows whether this was a permission, a read-only
                      // filesystem or a locked file.
                      file.not_writable
                    : t(edited ? "viewer.state.edited" : "viewer.state.saved")}
                  {!edited && autosaved?.path === path && ` ${t("viewer.autosave.done")}`}
                  {/* A reload the panel did by itself, said once and then gone. "Quietly"
                      means without a question, not without a word: somebody who looks
                      away and back has to be able to tell a file that changed from a file
                      they misread, and the difference is this sentence. It goes as soon as
                      they type, change tabs or save — each of which is them acting on
                      what they can now see. */}
                  {reloaded === path && ` ${t("viewer.changed.reloaded")}`}
                </span>
                {/* Find and replace, as a control, because the chord that also opens it
                    is not one the key sheet can print: ⌘F is the terminal's find and
                    stays it, so the editor's is ⌥⌘F, which is CodeMirror's binding and
                    not one of Tervin's. A feature reachable only by a chord nothing
                    names is a feature nobody finds. `CodeEditor` runs the same command
                    from both routes. */}
                {showing === "editor" && (
                  <Button
                    size="xs"
                    variant="ghost"
                    data-testid="file-find"
                    title={t("viewer.find.why")}
                    onClick={() => openFind(scroller.current)}
                  >
                    {t("viewer.find")}
                  </Button>
                )}
                {editable && (
                  <Button
                    size="xs"
                    variant="outline"
                    data-testid="file-save"
                    disabled={saving || !edited}
                    title={
                      edited
                        ? t("viewer.save.why", { path: file.path })
                        : t("viewer.save.nothing")
                    }
                    onClick={() => void save(true)}
                  >
                    {saving ? t("viewer.saving") : t("viewer.save")}
                  </Button>
                )}
                {editable && edited && (
                  <Button
                    size="xs"
                    variant="ghost"
                    data-testid="file-discard"
                    title={t("viewer.discard.why")}
                    onClick={() => setDiscarding(true)}
                  >
                    {t("viewer.discard")}
                  </Button>
                )}
              </>
            )}
          </div>
        )}

        <div
          ref={scroller}
          className="min-h-0 min-w-0 flex-1 select-text overflow-auto p-5"
          data-testid="markdown-body"
        >
          {refusal ? (
            <div className="flex min-w-0 flex-col items-start">
              <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground" data-testid="markdown-refusal">
                {refusal}
              </div>
              {/* The way out, so a refusal is an answer rather than a dead end.
                  A file this panel will not show is still a file the shell will:
                  `less` reads past the cap, `xxd` reads what is not UTF-8, and an
                  editor opens both. This control is the explorer's own route —
                  the shell-quoted path at the focused pane's prompt, nothing run —
                  offered from the place the reader hit the wall rather than left
                  to be rediscovered by closing the panel and finding the row again.

                  Outside the `.empty` element on purpose: the sentence in there is
                  the host's, word for word, and a button folded into it would read
                  as part of what the host said. */}
              <div className="px-6 pb-6">
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="viewer-type-path"
                  title={t("viewer.refused.copyPath.why", { path })}
                  onClick={() => {
                    copyPath(path);
                  }}
                >
                  {t("viewer.refused.copyPath")}
                </Button>
              </div>
            </div>
          ) : kind !== null ? (
            <PictureFile key={path} path={path} kind={kind} onRefused={setRefusal} />
          ) : file === null ? (
            <div className="text-xs text-muted-foreground">{t("viewer.reading")}</div>
          ) : nothingToShow ? (
            <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">
              This file is empty.{" "}
              {editable ? (
                <>
                  Switch to <strong>Edit</strong> to put the first line in it.
                </>
              ) : (
                // No route, because there is none: the host said this file cannot be
                // written, so an offer to add a line to it would be the empty state
                // pointing at a control the panel is deliberately not drawing.
                <>Nothing can be added to it here: {file.not_writable}</>
              )}
            </div>
          ) : comparing && compared !== null && theirs !== null ? (
            // The two versions, instead of the file. Instead rather than beside: the
            // panel is 860px at its widest and two columns of source in half of that is
            // two columns nobody can read, so the comparison takes the body and the way
            // back is the control that opened it. Nothing here writes, and both versions
            // are still exactly where they were when it closes.
            <FileCompare mine={text} theirs={theirs.text} />
          ) : showing === "editor" ? (
            // The editor, with its own gutter. The box this replaced was a `<textarea>`
            // and its comment argued that a gutter cannot stay aligned with one, which
            // was true of the arrangement it described — two elements wrapping to their
            // own rules drift a line apart on the first long line. CodeMirror draws the
            // numbers and the text in one layout, so a wrapped line keeps one number and
            // the trade is gone rather than taken the other way.
            //
            // 60vh, which the box before this one also took, and for its reason: tall
            // enough that a short file is not a slot and a long one is a page, and no
            // taller because the panel is capped at 80vh and the editor scrolls inside
            // it. The height is set here rather than in `CodeEditor`'s theme because it
            // is a fact about this panel's geometry and not about the editor.
            <div className="h-[60vh] min-h-0">
              <CodeEditor
                path={path}
                text={text}
                label={t("viewer.editable.label", { name: basename(path) })}
                at={at}
                onChange={edit}
                vim={s.appearance.editorVim}
                onSave={() => void save(true)}
                onVimMissing={() => s.pushNotice(t("viewer.vim.missing"))}
                extension={language.extension}
                onView={language.onView}
              />
            </div>
          ) : svg && rendered ? (
            <Picture of={text} type="image/svg+xml" alt={basename(path)} />
          ) : rendered ? (
            <div className="flex min-w-0 flex-col gap-4" style={{ maxWidth: MEASURE }}>
              <InFilePanel value={close}>
                <MarkdownBlocks blocks={blocks} onFollow={follow} />
              </InFilePanel>
            </div>
          ) : (
            // No measure. `MEASURE` is a bound on prose, where a line running the width
            // of the panel is a line nobody finishes; a source file's own line breaks
            // are already where its author put them, and narrowing the column would
            // wrap lines that fit for the sake of a rule about paragraphs.
            <FileView text={text} at={at} />
          )}
        </div>

        {language.bar}

        <div
          className="flex-none border-t px-3 py-2 text-xs text-pretty text-muted-foreground"
        >
          {/* Said once, here, rather than implied by three different absences — and one
              sentence per thing on screen, because what a rendered document owes a
              reader, what a box of characters owes them, and what a file they cannot
              change owes them are three different sentences.

              The old footer ended "This panel reads and never writes", which was the
              whole truth about it and is not any more. What replaces it is not a
              capability claimed louder but the same claim made exactly: an edit sits
              here until Save is pressed, and nothing else on this path writes.

              Two arms opened by naming what the reader is looking at — "The file's own
              characters, in a box", "The file's own characters, with its own line
              numbers beside them" — and both openings are gone. A box of characters and
              a column of numbered lines are the two things on this screen that need no
              caption. What each arm keeps is what the screen cannot show: when a write
              happens, and that nothing here is coloured. */}
          {kind !== null || (svg && showing === "reading" && rendered) ? (
            <>{t(kind === "pdf" ? "viewer.footer.pdf" : svg ? "viewer.footer.svg" : "viewer.footer.picture")}</>
          ) : showing === "editor" ? (
            <>
              {t(s.appearance.fileAutosave ? "viewer.footer.editor.autosave" : "viewer.footer.editor.press")}{" "}
              {t("viewer.footer.editor")}
            </>
          ) : rendered ? (
            <>
              {t("viewer.footer.rendered", {
                from: t(
                  edited ? "viewer.footer.rendered.edit" : "viewer.footer.rendered.file",
                ),
              })}
            </>
          ) : (
            <>
              {t("viewer.footer.plain")}
              {/* Only once the host has answered. During a read, and under a refusal,
                  "there is no editor" would be a claim about a file nobody has looked
                  at yet — and the refusal already has the panel's whole attention. */}
              {file !== null && !editable && <>{t("viewer.footer.noEditor")}</>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** What a link does, split out so the decision can be read without the panel around it. */
interface FollowPorts {
  notice: (message: string) => void;
  open: (path: string) => void;
  scrollTo: (id: string) => void;
}

/**
 * Act on one link, given the document it was in.
 *
 * Exported for its test: what a `javascript:` destination does is a claim worth
 * asserting directly, and the answer — nothing reaches the host at all — is not
 * visible from the outside of a click handler.
 */
export async function followTarget(
  target: MdTarget,
  documentPath: string,
  ports: FollowPorts,
): Promise<void> {
  switch (target.kind) {
    case "refused":
      // Already said beside the link. Repeating it on the rail would be shouting.
      return;

    case "anchor":
      ports.scrollTo(target.id);
      return;

    case "external": {
      // The same opener the terminal's links use, imported the same way: it is a
      // Tauri plugin, and a test that mounts this component has no host behind it.
      const opener = await import("@tauri-apps/plugin-opener").catch(() => null);
      if (opener === null) {
        ports.notice(t("viewer.link.noOpener", { url: target.url }));
        return;
      }
      try {
        if (!(await api.webLinkOpen(target.url))) await opener.openUrl(target.url);
      } catch (e) {
        // Said rather than swallowed. A link that was pressed and did nothing is
        // indistinguishable from a link that is merely slow.
        ports.notice(describeError(e));
      }
      return;
    }

    case "path": {
      // Every path, not only the markdown ones. This arm used to hand anything that was
      // not `.md` to the system handler, so following a link to a `.ts` file left Tervin
      // for whatever the OS had registered, while the link beside it to a `.md` opened
      // in the panel. One link in a document, two destinations, decided by an extension
      // the reader cannot see. The panel reads every text file and `fs_read_text` is the
      // one thing deciding what it will not show: too large, not text, outside the
      // project, each refused in the panel with its own reason. That answer belongs in
      // Tervin rather than in a foreign application that has already opened.
      ports.open(resolveAgainst(documentPath, target.path));
      return;
    }
  }
}

/** Resolve a document-relative path, leaving an absolute one alone. */
export function resolveAgainst(documentPath: string, href: string): string {
  if (href.startsWith("/")) return href;
  const parts = documentPath.split("/").slice(0, -1);
  for (const segment of href.split("/")) {
    if (segment === "." || segment === "") continue;
    // `..` is resolved here so the path shown in a refusal is the one meant, and
    // resolved again by the host, which canonicalises before it decides. Two
    // resolutions rather than one because only the second one is the check.
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Quote an anchor id for an attribute selector.
 *
 * `CSS.escape` is not in jsdom and the ids here are heading slugs, so the characters
 * that need handling are the quote and the backslash.
 */
function cssEscape(id: string): string {
  return id.replace(/["\\]/g, "\\$&");
}

// ------------------------------------------------------------------- blocks

/**
 * Draw a parsed document.
 *
 * Exported because a notebook's prose is markdown and there is one renderer for that in
 * this product. A second one would be a second answer to what a link does and what
 * happens to raw HTML, and the answers here — no `<a href>` anywhere, HTML shown as
 * source, images named rather than fetched — are the ones worth having in both places.
 */
export function MarkdownBlocks({
  blocks,
  onFollow,
}: {
  blocks: MdBlock[];
  onFollow: (target: MdTarget) => void;
}) {
  return (
    <>
      {blocks.map((block, i) => (
        <Block key={i} block={block} onFollow={onFollow} />
      ))}
    </>
  );
}

function Block({ block, onFollow }: { block: MdBlock; onFollow: (target: MdTarget) => void }) {
  switch (block.kind) {
    case "heading": {
      const Tag = (`h${Math.min(block.level, 6)}` as unknown) as "h1";
      // Three sizes for six levels: past the third, a document is using depth to
      // organise rather than to shout, and four more sizes would be four more
      // near-identical greys. Written as complete class names, so Tailwind can see each.
      const size = block.level === 1 ? "text-xl" : block.level === 2 ? "text-lg" : "text-[15px]";
      return (
        <Tag
          data-md-anchor={block.id}
          className={cn("m-0 leading-snug font-semibold text-foreground", size)}
        >
          <Inlines content={block.content} onFollow={onFollow} />
        </Tag>
      );
    }

    case "paragraph":
      return (
        <p className={PROSE}>
          <Inlines content={block.content} onFollow={onFollow} />
        </p>
      );

    case "code":
      return <CodeBlock block={block} />;

    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          start={block.ordered ? block.start : undefined}
          className={cn(PROSE, "pl-6")}
        >
          {block.items.map((item, i) => (
            <li key={i} className="mb-1">
              <div className="flex min-w-0 flex-col gap-1.5">
                <MarkdownBlocks blocks={item} onFollow={onFollow} />
              </div>
            </li>
          ))}
        </Tag>
      );
    }

    case "quote":
      return (
        <blockquote
          className="m-0 flex flex-col gap-2 border-l-2 pl-3 text-muted-foreground"
        >
          <MarkdownBlocks blocks={block.blocks} onFollow={onFollow} />
        </blockquote>
      );

    case "table":
      return (
        // Its own scroller: a wide table must not push the panel sideways, which is
        // what a table of shell commands does at any window somebody actually uses.
        <div className="max-w-full overflow-x-auto">
          <table
            data-testid="markdown-table"
            className="border-collapse text-sm"
          >
            <thead>
              <tr>
                {block.header.map((cell, i) => (
                  <th key={i} className={cn(CELL, "font-medium")} style={{ textAlign: block.align[i] ?? "left" }}>
                    <Inlines content={cell} onFollow={onFollow} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} className={CELL} style={{ textAlign: block.align[c] ?? "left" }}>
                      <Inlines content={cell} onFollow={onFollow} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case "rule":
      return <hr className="m-0 border-t" />;

    case "html":
      // The characters, as written, drawn as the source they are. Not rendered and
      // not hidden: a reader comparing this with the file has to find them here.
      return (
        <pre
          className={cn(CODE_BLOCK, "bg-transparent text-xs text-muted-foreground")}
          data-testid="markdown-html"
        >
          {block.text}
        </pre>
      );
  }
}

/**
 * Prose sizing.
 *
 * 14px, `text-sm`, because this is the one surface in Tervin whose job is to be read
 * for minutes at a time — spec 06.4 sets the floor for a document panel at 14.
 */
const PROSE = "m-0 text-sm leading-[1.6] text-pretty text-foreground";

const CELL = "border px-2 py-1 align-top";

// ------------------------------------------------------------------- inlines

function Inlines({
  content,
  onFollow,
}: {
  content: MdInline[];
  onFollow: (target: MdTarget) => void;
}) {
  return (
    <>
      {content.map((node, i) => (
        <Inline key={i} node={node} onFollow={onFollow} />
      ))}
    </>
  );
}

function Inline({ node, onFollow }: { node: MdInline; onFollow: (target: MdTarget) => void }) {
  switch (node.kind) {
    case "text":
      return <>{node.text}</>;

    case "code":
      return (
        <code
          // A rung of the scale rather than a fraction of the prose around it: a relative
          // size resolves to a different number in a heading, a paragraph and a cell.
          className="rounded-sm border bg-muted px-1 font-mono text-sm"
        >
          {node.text}
        </code>
      );

    case "emphasis":
      return (
        <em>
          <Inlines content={node.content} onFollow={onFollow} />
        </em>
      );

    case "strong":
      return (
        <strong className="font-semibold">
          <Inlines content={node.content} onFollow={onFollow} />
        </strong>
      );

    case "break":
      return <br />;

    case "image":
      // Named, never loaded. The reason is in this file's header; the sentence here
      // is what a reader needs, which is that something is missing and what it was.
      return (
        <span data-testid="markdown-image" className="text-xs text-muted-foreground" title={node.source}>
          [image not loaded{node.alt ? `: ${node.alt}` : ""}, {node.source}]
        </span>
      );

    case "link": {
      if (node.target.kind === "refused") {
        return (
          <span data-testid="markdown-refused-link">
            <Inlines content={node.content} onFollow={onFollow} />{" "}
            <span className="text-xs text-foreground">({node.target.reason})</span>
          </span>
        );
      }
      const label = inlineText(node.content);
      return (
        <button
          type="button"
          data-testid="markdown-link"
          // A button rather than an anchor, and the header says why: this window is
          // the workspace, so nothing in a document may navigate it.
          onClick={() => onFollow(node.target)}
          title={describeTarget(node.target)}
          aria-label={`${label}, ${describeTarget(node.target)}`}
          className="inline cursor-pointer border-0 bg-transparent p-0 text-left text-primary underline underline-offset-2 [font:inherit]"
        >
          <Inlines content={node.content} onFollow={onFollow} />
        </button>
      );
    }
  }
}

/** What pressing this link will do, in the words the tooltip and the label share. */
function describeTarget(target: MdTarget): string {
  switch (target.kind) {
    case "external":
      return t("viewer.link.external", { url: target.url });
    case "path":
      return t("viewer.link.here", { path: target.path });
    case "anchor":
      return t("viewer.link.anchor");
    case "refused":
      return target.reason;
  }
}
