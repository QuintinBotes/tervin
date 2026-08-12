/**
 * One terminal pane.
 *
 * Rendering is delegated to xterm.js rather than reimplemented. That is the most
 * important decision in the UI: xterm already handles the unglamorous parts of
 * terminal correctness — VT/ANSI state, wide characters and combining marks,
 * bracketed paste, mouse reporting, the alternate screen, reflow on resize — and
 * a hand-rolled renderer would spend years catching up while breaking Neovim and
 * tmux along the way.
 *
 * Bytes are written straight into xterm and never pass through React state. A
 * build log can emit megabytes a second; a `setState` per chunk would make the
 * app unusable exactly when the user most needs to watch output.
 *
 * What this component adds on top of xterm is the behaviour a terminal is
 * expected to have but xterm deliberately leaves to its host: smart selection,
 * paste safety, copy-on-select, a context menu, and search.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { stickyCommandFor } from "../lib/sticky";
import { Terminal, type ILink, type IMarker, type IViewportRange } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebglAddon } from "@xterm/addon-webgl";
import { CanvasAddon } from "@xterm/addon-canvas";
import { ImageAddon } from "@xterm/addon-image";
import "@xterm/xterm/css/xterm.css";

import * as api from "../lib/api";
import { describeError, overlayOpen, useWorkspace, type Appearance } from "../lib/store";
import { findLinks, pasteNeedsConfirmation, type LinkMatch } from "../lib/links";
import { chooseRenderer, markRendererAttempt } from "../lib/renderer";
import { findTheme, toXtermTheme } from "../design/themes";

interface Props {
  paneId: string;
  active: boolean;
  onFocus: () => void;
}

/** Per-pane handles, held outside React so effects can reach them cheaply. */
interface Handles {
  term: Terminal;
  fit: FitAddon;
  search: SearchAddon;
  /** Turns the live buffer back into terminal output, for session restore. */
  serialize: SerializeAddon;
  backendPaneId: string | null;
  disposed: boolean;
}

const handlesByPane = new Map<string, Handles>();

/**
 * Resize the terminal to its container, safely.
 *
 * `fit()` reaches into xterm's renderer to measure a cell. Called before the
 * renderer is attached — or while the container still measures zero, which is the
 * normal state for a flex child on its first layout pass — it throws
 * `undefined is not an object (evaluating 'this._renderer.value.dimensions')`.
 *
 * Both conditions are transient, so this checks for them and lets the next
 * `ResizeObserver` callback try again rather than failing the pane.
 */
function safeFit(handles: Handles, host: HTMLElement): boolean {
  if (handles.disposed) return false;
  if (host.clientWidth < 2 || host.clientHeight < 2) return false;
  try {
    handles.fit.fit();
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ pane commands
// Exposed as functions rather than context, so the palette and keymap can drive
// a pane without the component tree needing to know about them.

export interface SearchOptions {
  regex?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export function searchInPane(
  paneId: string,
  query: string,
  forward = true,
  options: SearchOptions = {},
): boolean {
  const handles = handlesByPane.get(paneId);
  if (!handles || !query) return false;
  const opts = {
    regex: options.regex ?? false,
    caseSensitive: options.caseSensitive ?? false,
    wholeWord: options.wholeWord ?? false,
    decorations: {
      matchBackground: "#D5AB68",
      matchOverviewRuler: "#D5AB68",
      activeMatchBackground: "#68AEA5",
      activeMatchColorOverviewRuler: "#68AEA5",
    },
  };
  try {
    return forward
      ? handles.search.findNext(query, opts)
      : handles.search.findPrevious(query, opts);
  } catch {
    // An in-progress regex such as `[` is a parse error, not a failure worth
    // surfacing — the user is still typing.
    return false;
  }
}

export function clearSearch(paneId: string): void {
  handlesByPane.get(paneId)?.search.clearDecorations();
}

export function selectionInPane(paneId: string): string {
  return handlesByPane.get(paneId)?.term.getSelection() ?? "";
}

/** Type text into a pane without submitting it. */
export function writeToPane(paneId: string, text: string): void {
  const handles = handlesByPane.get(paneId);
  if (!handles?.backendPaneId) return;
  void api.ptyWrite(handles.backendPaneId, new TextEncoder().encode(text));
}

/**
 * The pane's visible history as terminal output, ready to be written back.
 *
 * Bounded here as well as in the store: serialising 10,000 lines of colourised output
 * produces megabytes, and doing that for a dozen panes on every save would cost more
 * than the feature is worth. The newest screenfuls are what a restored pane needs.
 */
export function serialisePane(paneId: string, lines = 2000): string | null {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return null;
  try {
    return handles.serialize.serialize({ scrollback: lines });
  } catch {
    // Serialising is a convenience, and a renderer in an odd state must not be able to
    // stop the session from being saved at all.
    return null;
  }
}

export function clearPane(paneId: string): void {
  handlesByPane.get(paneId)?.term.clear();
}

export function selectAllInPane(paneId: string): void {
  handlesByPane.get(paneId)?.term.selectAll();
}

export function scrollPane(paneId: string, lines: number): void {
  handlesByPane.get(paneId)?.term.scrollLines(lines);
}

/** Whether the pane is showing a full-screen program. */
export function paneUsesAltScreen(paneId: string): boolean {
  const term = handlesByPane.get(paneId)?.term;
  return term ? term.buffer.active.type === "alternate" : false;
}

// ------------------------------------------------------------------ component

interface ContextMenuState {
  x: number;
  y: number;
  selection: string;
  link: LinkMatch | null;
}

interface PasteConfirm {
  text: string;
  reason: string;
  lines: number;
}

/** A path the host resolved, refused to open on its own, and wants an answer about. */
interface OpenConfirm {
  /** Where it points after symlinks — the only string that says where this goes. */
  path: string;
  reason: string;
}

/**
 * What acting on a link may do besides opening it.
 *
 * Passed rather than reached for, because `activateLink` is called from the xterm link
 * provider and from the context menu, and neither is inside the component's render.
 */
interface LinkActions {
  /** Ask before opening a path the host would not open unprompted. */
  confirm: (request: OpenConfirm) => void;
  /** Say why nothing happened. */
  notice: (message: string) => void;
}

export function TerminalPane({ paneId, active, onFocus }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appearance = useWorkspace((s) => s.appearance);
  const cwd = useWorkspace((s) => s.panes[paneId]?.cwd);
  const threadId = useWorkspace((s) => s.panes[paneId]?.threadId ?? null);
  const program = useWorkspace((s) => s.panes[paneId]?.program ?? null);
  const paneArgs = useWorkspace((s) => s.panes[paneId]?.args);
  const paneEnv = useWorkspace((s) => s.panes[paneId]?.env);
  // The pane id this one is standing in for, set only by session restore. Read once at
  // mount rather than subscribed to: history is written before the shell starts and
  // must not be replayed if the value changes later.
  const restoreKey = useWorkspace((s) => s.panes[paneId]?.restoreKey ?? null);
  const markPaneExited = useWorkspace((s) => s.markPaneExited);
  const setPaneCwd = useWorkspace((s) => s.setPaneCwd);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  /** True while a dialog is layered over the workspace. */
  const blocked = useWorkspace(overlayOpen);

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [pasteConfirm, setPasteConfirm] = useState<PasteConfirm | null>(null);
  const [openConfirm, setOpenConfirm] = useState<OpenConfirm | null>(null);
  // Both members are stable for the life of the component — a `useState` setter and a
  // store action — so the mount-only effect below can capture this object safely.
  const linkActions: LinkActions = { confirm: setOpenConfirm, notice: pushNotice };
  /**
   * The command whose output fills the top of the viewport, when its own line has
   * scrolled out of sight.
   *
   * Long output is the case where a terminal loses you: three screens into a build log,
   * the command that produced it is gone and there is nothing on screen that says what
   * you are reading.
   */
  const [sticky, setSticky] = useState<string | null>(null);

  // Kept in a ref so the xterm callbacks below always read the current value
  // without needing to be rebuilt when settings change.
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;

  const sendPaste = useCallback((text: string) => {
    const handles = handlesByPane.get(paneId);
    if (!handles?.backendPaneId) return;
    // Let xterm frame the paste: it adds the bracketed-paste markers when the
    // application has asked for them, which is the whole safety mechanism.
    handles.term.paste(text);
  }, [paneId]);

  // Create the terminal and its PTY exactly once per pane.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const a = appearanceRef.current;
    const term = new Terminal({
      allowProposedApi: true,
      cursorBlink: a.cursorBlink,
      cursorStyle: a.cursorStyle,
      fontFamily: a.fontFamily,
      fontSize: a.fontSize,
      lineHeight: a.lineHeight,
      scrollback: a.scrollback,
      theme: toXtermTheme(findTheme(a.themeId)),
      convertEol: false,
      macOptionIsMeta: true,
      rightClickSelectsWord: false,
      // What counts as a word for double-click. Configurable because a shell
      // command line tokenises differently from prose.
      wordSeparator: a.wordSeparators,
      // Announce output to assistive technology.
      screenReaderMode: a.screenReaderMode,
      fontLigatures: a.ligatures,
    } as ConstructorParameters<typeof Terminal>[0]);

    const fit = new FitAddon();
    const search = new SearchAddon();
    term.loadAddon(fit);
    term.loadAddon(search);
    const serialize = new SerializeAddon();
    term.loadAddon(serialize);
    // Unicode 11 widths: without it, CJK and emoji misalign the whole grid.
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = "11";

    // Sixel and iTerm2 inline images. Skipped on the DOM renderer, where the
    // addon has no canvas to composite into and is the likely crash suspect
    // anyway if we got here by falling back.
    try {
      if (chooseRenderer().mode !== "dom") term.loadAddon(
        new ImageAddon({
          // Bounded, because a program can emit images faster than they are
          // scrolled away and this is a per-pane cost.
          storageLimit: 48,
          enableSizeReports: true,
          sixelSupport: true,
          iipSupport: true,
        }),
      );
    } catch {
      // Images are additive; a failure here must not stop the pane opening.
    }

    // A host element must contain exactly one terminal.
    //
    // `Terminal.dispose()` does not reliably remove its own DOM, and React
    // StrictMode mounts every effect twice in development — so without this the
    // host accumulates orphaned `.xterm` elements. They stack vertically in
    // normal block layout, which is what put empty grey bands above and below
    // the live terminal.
    host.replaceChildren();
    term.open(host);

    if (host.childElementCount !== 1) {
      api.uiLog(
        "warn",
        `pane ${paneId}: host holds ${host.childElementCount} children after open`,
      );
    }

    // Renderer selection.
    //
    // WebGL is what keeps a streaming log at frame rate, but it drives a real GPU
    // driver from inside a system webview and can take the whole web content
    // process down with it — a failure no `catch` here can see, because there is
    // no exception, just a dead process and a blank window.
    //
    // So the attempt is recorded durably first. If this run never paints, the
    // next launch reads that record and steps down to a safer renderer. See
    // lib/renderer for the full reasoning.
    const { mode: rendererMode, reason: rendererReason } = chooseRenderer();
    markRendererAttempt(rendererMode);

    if (rendererMode === "webgl") {
      try {
        const webgl = new WebglAddon();
        // Context loss is recoverable and distinct from a crash: drop the addon
        // and let the DOM renderer take over for this pane.
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
      } catch {
        try {
          term.loadAddon(new CanvasAddon());
        } catch {
          // The DOM renderer stays active: slower, still correct.
        }
      }
    } else if (rendererMode === "canvas") {
      try {
        term.loadAddon(new CanvasAddon());
      } catch {
        // As above.
      }
    }
    // "dom" needs no addon; it is xterm's built-in renderer.

    if (rendererReason) {
      pushNotice(rendererReason);
    }

    // One marker per command start, so the viewport can be mapped back to a command.
    // Markers are xterm's own: they move with reflow and dispose themselves when their
    // line is trimmed out of scrollback, which is exactly the bookkeeping this would
    // otherwise have to do by hand and get wrong.
    const marks: { marker: IMarker; command: string }[] = [];

    const handles: Handles = {
      term,
      fit,
      search,
      serialize,
      backendPaneId: null,
      disposed: false,
    };
    handlesByPane.set(paneId, handles);

    // ----------------------------------------------------------- smart links
    // One provider for every kind, so overlap resolution happens once and two
    // providers can never half-cover the same span.
    const linkDisposable = term.registerLinkProvider({
      provideLinks(lineNumber, callback) {
        const line = term.buffer.active.getLine(lineNumber - 1);
        if (!line) {
          callback(undefined);
          return;
        }
        const text = line.translateToString(true);
        const matches = findLinks(text);
        if (matches.length === 0) {
          callback(undefined);
          return;
        }

        const links: ILink[] = matches.map((match) => ({
          // xterm ranges are 1-based and inclusive at both ends.
          range: {
            start: { x: match.start + 1, y: lineNumber },
            end: { x: match.end, y: lineNumber },
          },
          text: match.text,
          activate: () => void activateLink(match, paneId, linkActions),
          hover: (_e: MouseEvent, _t: string) => undefined,
          leave: () => undefined,
        }));
        callback(links);
      },
    });

    // ---------------------------------------------------------- paste safety
    // Intercepted on the textarea rather than left to xterm, because the
    // decision to warn depends on whether the *application* enabled bracketed
    // paste — which xterm knows but does not act on.
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text") ?? "";
      if (!text) return;
      const verdict = pasteNeedsConfirmation(text, term.modes.bracketedPasteMode);
      if (!verdict.needed) return;
      event.preventDefault();
      event.stopPropagation();
      setPasteConfirm({ text, reason: verdict.reason ?? "", lines: verdict.lines });
    };
    term.textarea?.addEventListener("paste", onPaste);

    // -------------------------------------------------------- copy on select
    const selectionSub = term.onSelectionChange(() => {
      if (!appearanceRef.current.copyOnSelect) return;
      const selection = term.getSelection();
      if (selection) void navigator.clipboard.writeText(selection).catch(() => {});
    });

    // ------------------------------------------------------------- PTY wiring
    //
    // Deferred to after the first layout: the shell is told its size once, at
    // startup, so starting it before the pane has measured would give it the
    // wrong geometry and make the first prompt wrap badly.
    // Written before the shell starts, so the first prompt lands after the restored
    // history rather than on top of it.
    //
    // Written straight to the terminal and never through the PTY, which matters: the
    // Block engine only sees bytes from the shell, so replaying old output cannot
    // fabricate Blocks for commands that already ran. (`SerializeAddon` emits cell
    // contents and colour attributes; the OSC markers Blocks are built from are
    // consumed as they stream and are not part of the buffer.)
    const restoreScrollback = async () => {
      if (!restoreKey || handles.disposed) return;
      try {
        // The backend refuses to return output saved against a different program, so a
        // local shell's history cannot reappear inside an SSH session.
        const saved = await api.scrollbackLoad(restoreKey, program ?? null);
        if (!saved || handles.disposed) return;
        term.write(saved);
        // Said plainly, because a restored screen is indistinguishable from a live one
        // and someone could otherwise believe a command is still running.
        term.write(
          "\r\n\x1b[2m── restored from your last session; nothing above is running ──\x1b[0m\r\n",
        );
      } catch {
        // A pane with no history is the normal case, not a failure worth a notice.
      }
    };

    const startPty = () => {
      if (handles.disposed || handles.backendPaneId) return;
      void api
      .ptySpawn(
        {
          cwd: cwd ?? null,
          cols: term.cols,
          rows: term.rows,
          // Absent for a plain shell; set for SSH, tmux, serial and agent panes.
          program,
          args: paneArgs ?? [],
          env: paneEnv ?? [],
          thread_id: threadId,
        },
        (bytes) => {
          if (!handles.disposed) term.write(bytes);
        },
      )
      .then((response) => {
        handles.backendPaneId = response.pane_id;
        // Integration is injected automatically, so this only fires when it
        // genuinely could not be — and then it says why.
        if (!response.integration_installed) {
          pushNotice(
            response.integration_note ??
              `Commands in this pane will not be captured as Blocks: Tervin has no shell hook for ${
                response.shell ?? "this shell"
              }.`,
          );
        }
      })
      .catch((e) => {
        term.writeln(`\x1b[31mCould not start a shell: ${String(e)}\x1b[0m`);
      });
    };

    /**
     * Bring the pane up: history first, then the shell.
     *
     * Both routes below reach here, and the latch is what makes that safe. The frame
     * callbacks are the intended path; the `ResizeObserver` is the recovery path for a
     * pane whose first layout measured zero — and it is also the *only* path when
     * frame callbacks are throttled, which a window that is not on top can be.
     *
     * The restore used to hang off the frame callbacks alone, so in that case the pane
     * started its shell through the observer and skipped its history entirely: a
     * restored pane came back empty, without the line that says nothing above it is
     * running, and the save that follows a restore then deleted the output it had not
     * read. The latch also means a pane cannot be started twice, which two observer
     * callbacks in quick succession could otherwise do — `startPty`'s own guard reads
     * an id that is not set until its spawn resolves.
     */
    let starting = false;
    const startPane = () => {
      if (handles.disposed || starting) return;
      starting = true;
      // The shell is not made to wait on a database read completing successfully,
      // because a slow restore must not delay a usable prompt.
      void restoreScrollback().finally(startPty);
    };

    // Two frames: one for the browser to lay the flex tree out, one for xterm to
    // attach its renderer. Only then can the terminal be measured.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        safeFit(handles, host);
        startPane();
      });
    });

    /** The command owning the top visible line, or null when its own line is visible. */
    const recomputeSticky = () => {
      if (handles.disposed) return;
      setSticky(
        stickyCommandFor(
          marks.map((m) => ({ line: m.marker.line, command: m.command })),
          term.buffer.active.viewportY,
          term.buffer.active.type === "alternate",
        ),
      );
    };

    const scrollSub = term.onScroll(recomputeSticky);
    // Also on resize: reflow moves every marker, so a header correct a moment ago can
    // become the wrong one without any scrolling at all.
    const resizeStickySub = term.onResize(recomputeSticky);

    const startedUnlisten = api.on<api.BlockSummary>("block://started", (block) => {
      if (handles.disposed || block.pane_id !== handles.backendPaneId) return;
      // Registered inside a write callback, not immediately. `term.write` is buffered, so
      // at the moment this event arrives the bytes that moved the cursor to the command's
      // line may not have been applied yet, and the marker would land a line or two off.
      term.write("", () => {
        if (handles.disposed) return;
        const marker = term.registerMarker(0);
        if (!marker) return;
        marks.push({ marker, command: block.command });
        marker.onDispose(() => {
          const i = marks.findIndex((m) => m.marker === marker);
          if (i >= 0) marks.splice(i, 1);
        });
        // Bounded independently of xterm's own disposal, so a session that never scrolls
        // cannot accumulate markers without limit.
        if (marks.length > 500) marks.splice(0, marks.length - 500);
      });
    });

    const dataSub = term.onData((data) => {
      if (handles.backendPaneId) {
        void api.ptyWrite(handles.backendPaneId, new TextEncoder().encode(data));
      }
    });

    // Binary data from some paste and mouse paths must not be UTF-8 encoded.
    const binarySub = term.onBinary((data) => {
      if (!handles.backendPaneId) return;
      const bytes = new Uint8Array(data.length);
      for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i) & 0xff;
      void api.ptyWrite(handles.backendPaneId, bytes);
    });

    const resizeSub = term.onResize(({ cols, rows }) => {
      if (handles.backendPaneId) void api.ptyResize(handles.backendPaneId, cols, rows);
    });

    // ResizeObserver rather than a window listener: a pane also changes size
    // when a sibling moves or the inspector opens.
    const observer = new ResizeObserver(() => {
      // Also the recovery path for a pane whose first layout was zero-sized: the
      // observer fires again once it has real dimensions.
      if (safeFit(handles, host)) startPane();
    });
    observer.observe(host);

    // A `cd` in this pane's shell.
    //
    // Handled here rather than centrally, and that is the whole point: the backend
    // names a pane by the `PaneId` *it* generated in `pty_spawn`, while the store keys
    // panes by the id the UI made before the shell existed. The two are different
    // strings, so a listener that used the payload's id to look a pane up found
    // nothing and silently did nothing — which is why a pane's directory never moved.
    // Only the component knows both ids, which is why `pane://exited` below is here too.
    //
    // A remote path does not exist on this machine, so recording it as this pane's
    // directory would point completion and the file explorer at nothing.
    const cwdUnlisten = api.on<{ paneId: string; cwd: string; host: string | null }>(
      "pane://cwd",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId || payload.host) return;
        setPaneCwd(paneId, payload.cwd);
      },
    );

    const exitUnlisten = api.on<{ paneId: string; exitCode: number | null }>(
      "pane://exited",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId) return;
        markPaneExited(paneId, payload.exitCode);
        term.writeln(
          `\r\n\x1b[90m[process exited${
            payload.exitCode === null ? "" : ` with status ${payload.exitCode}`
          }]\x1b[0m`,
        );
      },
    );

    return () => {
      handles.disposed = true;
      observer.disconnect();
      linkDisposable.dispose();
      selectionSub.dispose();
      dataSub.dispose();
      binarySub.dispose();
      resizeSub.dispose();
      scrollSub.dispose();
      resizeStickySub.dispose();
      void startedUnlisten.then((un) => un());
      term.textarea?.removeEventListener("paste", onPaste);
      void cwdUnlisten.then((un) => un());
      void exitUnlisten.then((un) => un());
      if (handles.backendPaneId) void api.ptyClose(handles.backendPaneId).catch(() => {});
      handlesByPane.delete(paneId);
      term.dispose();
      // Belt and braces: dispose is not guaranteed to detach the element.
      host.replaceChildren();
    };
    // Keyed only on paneId: appearance is applied in place below, and
    // re-creating the terminal on a font change would kill the shell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paneId]);

  // Apply appearance in place, so a theme or font change is instant and does not
  // disturb the running session.
  useEffect(() => {
    const handles = handlesByPane.get(paneId);
    const host = hostRef.current;
    if (!handles || !host) return;
    applyAppearance(handles.term, appearance);
    // A font change alters cell size, so the grid has to be remeasured.
    safeFit(handles, host);
  }, [paneId, appearance]);

  // Focus follows the active pane — but never while something is layered over the
  // workspace. A pane holding focus under a dialog sends the dialog's keystrokes to
  // the shell instead, and `Return` in an approval sheet would run a command. The
  // overlays focus their own controls; this is the guard that makes a future one
  // safe by default.
  useEffect(() => {
    const term = handlesByPane.get(paneId)?.term;
    if (!term) return;
    if (blocked) {
      term.blur();
    } else if (active) {
      term.focus();
    }
  }, [active, blocked, paneId]);

  // Close the context menu on any outside interaction.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  const onContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    const term = handlesByPane.get(paneId)?.term;
    const selection = term?.getSelection() ?? "";
    // Offer to act on whatever is under the pointer, not just the selection.
    const link = selection ? (findLinks(selection)[0] ?? null) : null;
    setMenu({ x: event.clientX, y: event.clientY, selection, link });
  };

  return (
    <div
      className="terminal-surface grow"
      style={{
        background: "var(--tervin-terminal-bg)",
        padding: "var(--sp-3)",
        minHeight: 0,
        minWidth: 0,
        overflow: "hidden",
        position: "relative",
      }}
      onMouseDown={onFocus}
      onContextMenu={onContextMenu}
    >
      {sticky && (
        <div
          // Pinned over the output rather than pushing it down: the terminal's row count
          // is what the shell was told, and taking a row away mid-session would reflow
          // everything and misalign a full-screen program.
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 5,
            padding: "3px var(--sp-3)",
            background: "color-mix(in srgb, var(--tervin-terminal-bg) 92%, var(--tervin-ink))",
            borderBottom: "1px solid var(--tervin-line)",
            fontSize: "var(--text-meta)",
            fontFamily: "var(--tervin-font-mono, monospace)",
            color: "var(--tervin-ink-2)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            // Clicks belong to the terminal underneath; this is a label, not a control.
            pointerEvents: "none",
          }}
          aria-hidden="true"
          title={sticky}
        >
          <span style={{ opacity: 0.6 }}>$ </span>
          {sticky}
        </div>
      )}
      <div
        ref={hostRef}
        // `display: flex` rather than block: if anything ever does leave a second
        // element behind, it cannot silently stack and shrink the real terminal.
        style={{ width: "100%", height: "100%", display: "flex", minHeight: 0 }}
      />

      {menu && (
        <ContextMenu
          state={menu}
          paneId={paneId}
          actions={linkActions}
          onClose={() => setMenu(null)}
        />
      )}

      {pasteConfirm && (
        <PasteConfirmDialog
          paste={pasteConfirm}
          onCancel={() => setPasteConfirm(null)}
          onConfirm={() => {
            sendPaste(pasteConfirm.text);
            setPasteConfirm(null);
          }}
        />
      )}

      {openConfirm && (
        <OpenConfirmDialog
          request={openConfirm}
          onCancel={() => setOpenConfirm(null)}
          onConfirm={() => {
            // The resolved path, not the text that was clicked: it is what the dialog
            // showed, and what the answer was about.
            void openThroughHost(openConfirm.path, linkActions, true);
            setOpenConfirm(null);
          }}
        />
      )}
    </div>
  );
}

// -------------------------------------------------------------------- pieces

function ContextMenu({
  state,
  paneId,
  actions,
  onClose,
}: {
  state: ContextMenuState;
  paneId: string;
  actions: LinkActions;
  onClose: () => void;
}) {
  const s = useWorkspace();
  const items: { label: string; run: () => void; disabled?: boolean }[] = [
    {
      label: "Copy",
      disabled: !state.selection,
      run: () => void navigator.clipboard.writeText(state.selection),
    },
    {
      label: "Paste",
      run: () => {
        void navigator.clipboard.readText().then((text) => writeToPane(paneId, text));
      },
    },
    { label: "Select all", run: () => selectAllInPane(paneId) },
  ];

  if (state.link) {
    items.unshift({
      label: state.link.hint,
      run: () => void activateLink(state.link!, paneId, actions),
    });
  }

  if (state.selection) {
    items.push({
      label: "Send selection to agent",
      run: () => {
        s.setInspectorTab("thread");
        s.stageAttachment({ kind: "selection", text: state.selection });
      },
    });
  }

  items.push(
    { label: "Search in this pane", run: () => s.setSearch(true) },
    { label: "Clear terminal", run: () => clearPane(paneId) },
  );

  return (
    <div
      className="overlay-surface"
      role="menu"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        // Nudged inside the viewport so a menu near an edge stays reachable.
        left: Math.min(state.x, window.innerWidth - 240),
        top: Math.min(state.y, window.innerHeight - items.length * 26 - 16),
        minWidth: 220,
        padding: "var(--sp-1) 0",
        zIndex: 300,
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            item.run();
            onClose();
          }}
          className="row truncate"
          style={{
            width: "100%",
            height: 26,
            padding: "0 var(--sp-6)",
            fontSize: "var(--text-control)",
            color: item.disabled ? "var(--tervin-dim)" : "var(--tervin-ink)",
            textAlign: "left",
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The multi-line paste warning.
 *
 * Shows the text itself, because the question "is this safe to run" cannot be
 * answered without seeing what it is.
 */
function PasteConfirmDialog({
  paste,
  onCancel,
  onConfirm,
}: {
  paste: PasteConfirm;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm paste"
      onClick={onCancel}
      style={{ display: "grid", placeItems: "center", padding: "var(--sp-9)" }}
    >
      <div
        className="overlay-surface col"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(560px, 96vw)", maxHeight: "70vh" }}
      >
        <div
          className="row"
          style={{
            padding: "var(--sp-5) var(--sp-7)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          <span className="dot dot-amber" />
          <strong style={{ fontSize: "var(--text-subsection)" }}>Paste {paste.lines} lines?</strong>
        </div>

        <div style={{ padding: "var(--sp-7)", overflow: "auto" }}>
          <p className="meta" style={{ margin: 0, textWrap: "pretty" }}>
            {paste.reason}
          </p>
          <pre
            className="mono selectable"
            style={{
              margin: "var(--sp-5) 0 0",
              padding: "var(--sp-4)",
              background: "var(--tervin-bg)",
              border: "1px solid var(--tervin-line)",
              borderRadius: "var(--radius-control)",
              maxHeight: 260,
              overflow: "auto",
              fontSize: "var(--font-mono-size)",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {paste.text}
          </pre>
        </div>

        <div
          className="row"
          style={{
            padding: "var(--sp-5) var(--sp-7)",
            borderTop: "1px solid var(--tervin-line)",
          }}
        >
          <span className="meta grow">
            Enabling bracketed paste in your shell removes this prompt.
          </span>
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={onConfirm} autoFocus>
            Paste
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The prompt for a path outside the project.
 *
 * Shows where the path resolves to rather than the text that was clicked, because
 * those differ exactly when the answer matters: a symlink sitting inside the project
 * can name somewhere else entirely.
 */
function OpenConfirmDialog({
  request,
  onCancel,
  onConfirm,
}: {
  request: OpenConfirm;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm opening a path outside the project"
      onClick={onCancel}
      style={{ display: "grid", placeItems: "center", padding: "var(--sp-9)" }}
    >
      <div
        className="overlay-surface col"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(560px, 96vw)", maxHeight: "70vh" }}
      >
        <div
          className="row"
          style={{
            padding: "var(--sp-5) var(--sp-7)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          <span className="dot dot-amber" />
          <strong style={{ fontSize: "var(--text-subsection)" }}>
            Open a path outside the project?
          </strong>
        </div>

        <div style={{ padding: "var(--sp-7)", overflow: "auto" }}>
          <p className="meta" style={{ margin: 0, textWrap: "pretty" }}>
            {request.reason}
          </p>
          <pre
            className="mono selectable"
            style={{
              margin: "var(--sp-5) 0 0",
              padding: "var(--sp-4)",
              background: "var(--tervin-bg)",
              border: "1px solid var(--tervin-line)",
              borderRadius: "var(--radius-control)",
              fontSize: "var(--font-mono-size)",
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
            }}
          >
            {request.path}
          </pre>
        </div>

        <div
          className="row"
          style={{
            padding: "var(--sp-5) var(--sp-7)",
            borderTop: "1px solid var(--tervin-line)",
          }}
        >
          <span className="meta grow">Opens with your default application for this file.</span>
          {/* Focus starts on Cancel, unlike the paste prompt: this dialog exists
              because the destination is somewhere it should not be, and a stray
              Return must not be the thing that opens it. */}
          <button className="btn" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={onConfirm}>
            Open
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- helpers

/**
 * Act on a recognised span, resolving a relative path against the pane's directory.
 *
 * Given the pane rather than the directory, and read from the store at the moment of
 * the click. The directory used to be passed in, which meant each caller supplied its
 * own: the xterm link provider is built in a mount-only effect and so captured the
 * directory the pane was *spawned* in, while the context menu took a prop and followed
 * `cd`. Left- and right-clicking the same underlined `widget.py` then opened two
 * different files — and only once `pane://cwd` began updating the store, which is to
 * say the moment the feature started working. One reader is what makes them agree.
 */
export async function activateLink(
  match: LinkMatch,
  paneId: string,
  actions: LinkActions,
): Promise<void> {
  const cwd = useWorkspace.getState().panes[paneId]?.cwd ?? ".";
  const opener = await import("@tauri-apps/plugin-opener").catch(() => null);

  switch (match.kind) {
    case "url":
      await opener?.openUrl(match.text);
      return;

    case "port":
      await opener?.openUrl(`http://localhost:${match.port}`);
      return;

    case "email":
      await opener?.openUrl(`mailto:${match.text}`);
      return;

    case "file":
    case "stack-frame": {
      if (!match.path) return;
      const absolute = match.path.startsWith("/")
        ? match.path
        : `${cwd.replace(/\/$/, "")}/${match.path.replace(/^\.\//, "")}`;
      await openThroughHost(absolute, actions);
      return;
    }

    case "commit":
    case "issue":
      // No unambiguous destination exists — the remote and issue tracker are
      // project-specific — so the reference is copied rather than guessed at.
      await navigator.clipboard.writeText(match.text).catch(() => {});
      return;
  }
}

/**
 * Ask the host to open a path, and act on what it says.
 *
 * The host opens it with the system handler, which respects the user's own default
 * editor rather than Tervin picking one — but it decides first, because it is the
 * side that knows the project root. A path outside it comes back unopened.
 *
 * Nothing here is swallowed. This call used to end in `.catch(() => {})`, so a path
 * that had been moved or deleted produced a click that did nothing at all, which from
 * the outside is the same as an open that is merely slow.
 */
async function openThroughHost(
  path: string,
  actions: LinkActions,
  confirmed = false,
): Promise<void> {
  try {
    const outcome = await api.openPath(path, confirmed);
    if (outcome.kind === "needs_confirmation") {
      actions.confirm({ path: outcome.path, reason: outcome.reason });
    }
  } catch (e) {
    actions.notice(describeError(e));
  }
}

function applyAppearance(term: Terminal, a: Appearance): void {
  const theme = findTheme(a.themeId);
  term.options.theme = toXtermTheme(theme);
  term.options.fontFamily = a.fontFamily;
  term.options.fontSize = a.fontSize;
  term.options.lineHeight = a.lineHeight;
  term.options.cursorStyle = a.cursorStyle;
  term.options.cursorBlink = a.cursorBlink;
  term.options.scrollback = a.scrollback;
  term.options.wordSeparator = a.wordSeparators;
  term.options.screenReaderMode = a.screenReaderMode;
}

export type { IViewportRange };
