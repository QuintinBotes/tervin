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
 * expected to have but xterm deliberately leaves to its host: paste safety,
 * copy-on-select, a context menu, search, and the link provider below.
 * Selection itself is xterm's, configured through `wordSeparator` — Tervin
 * chooses what counts as a word, it does not implement the selecting.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { nextMarkLine } from "../lib/blocknav";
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
import {
  chooseRenderer,
  clearRendererAttempt,
  markRendererAttempt,
  type RendererMode,
} from "../lib/renderer";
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
  /**
   * One entry per command start, in the order they were recorded.
   *
   * Markers are xterm's own: they move with reflow and dispose themselves when their
   * line is trimmed out of scrollback, which is exactly the bookkeeping this would
   * otherwise have to do by hand and get wrong.
   *
   * Here rather than in the mount effect's closure, because ⌘↑ and ⌘↓ arrive through
   * `runAction`, outside React entirely — the same reason `term` and `search` are here.
   */
  marks: { marker: IMarker; command: string }[];
  /**
   * Why this pane will never record a command boundary, in the words it already used,
   * or null.
   *
   * Null covers two different states — integration is installed, and the shell has not
   * answered yet — and they must not be reported as one: a pane that has not answered
   * has no evidence either way, so it is not told that Blocks are off.
   */
  noBlocksReason: string | null;
  /**
   * The renderer this pane attached — not the one `chooseRenderer` asked for.
   *
   * The two differ whenever addon activation throws, which is what happens on a machine
   * with no usable GPU, and they stop agreeing again later when a WebGL context is lost
   * and the pane drops to xterm's built-in DOM renderer. Settings reports this rather
   * than the choice, because "WebGL is selected" and "WebGL is drawing" are different
   * claims and only the second is worth showing.
   *
   * "Attached" is as far as this goes: the addon took the terminal without throwing. It
   * is not a claim that a frame was painted — that is what the attempt marker is for,
   * and it is deliberately a separate mechanism because a driver can take the process
   * down with no exception for anything here to catch.
   */
  renderer: RendererMode;
  backendPaneId: string | null;
  disposed: boolean;
}

const handlesByPane = new Map<string, Handles>();

/**
 * How long the pane border stays marked after a bell, in milliseconds.
 *
 * 180ms is roughly eleven frames at 60Hz: long enough to register in peripheral
 * vision while looking at another pane, and short enough that a shell ringing once
 * per ambiguous completion — which is what a bell mostly is in practice — does not
 * leave the border permanently lit.
 *
 * `base.css` fades the mark over the same span. That duration is written there as a
 * literal and checked against this one by `design/bell-pulse.test.ts`, because an
 * animation outlasting the attribute would snap the border back mid-fade.
 */
const BELL_PULSE_MS = 180;

/**
 * How long the audible bell sounds, in seconds.
 *
 * A bell is a notification, not a sound effect. 90ms is past the ~50ms where a tone
 * stops reading as a click and well short of anything that could be described as a
 * chime.
 */
const BELL_TONE_SECONDS = 0.09;

/**
 * One audio context for the process, built the first time a bell is actually heard.
 *
 * Not per pane and not at startup: a context opens a hardware output stream, WebKit
 * caps how many a page may have, and a workspace that has never sounded a bell should
 * not be holding an audio device open at all.
 */
let bellAudio: AudioContext | null = null;

/**
 * Sound the bell.
 *
 * Synthesised rather than shipped as an asset. A file would have to be fetched or
 * inlined, and the fetch is the part that matters: this codebase does not add network
 * paths, and a `data:` URI large enough to hold a tone is worse than fifteen lines of
 * oscillator. Nothing leaves the machine either way.
 *
 * Silent — not an error — where there is no Web Audio at all. That is jsdom, and it is
 * also a webview with audio disabled by policy; in both, the visual bell is still the
 * thing carrying the message.
 */
function soundBell(): void {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    bellAudio ??= new Ctor();
    const ctx = bellAudio;
    // A context created before the user has interacted with the page starts suspended
    // and stays that way until asked; by the time a shell can ring, they have.
    if (ctx.state === "suspended") void ctx.resume();

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    // 880Hz — A5. High enough to be heard over a fan and a keyboard, low enough not to
    // be piercing, and a pure tone so it cannot be mistaken for a system alert.
    osc.frequency.value = 880;
    // Ramped in and out rather than switched. A sine gated with square edges clicks at
    // both ends, and the click is louder than the tone.
    //
    // Peaks at 0.06 of full scale, about -24dBFS. The system output volume is the
    // control the user already has for this; the bell's own job is to sit below
    // anything else the machine might be playing rather than to compete with it.
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + BELL_TONE_SECONDS);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + BELL_TONE_SECONDS);
  } catch {
    // Audio is additive. A context that refuses to build must not take the visual bell
    // down with it, and a bell is not worth a notice.
  }
}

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

/** What a move between command starts did, and what the user should be told about it. */
export type BlockNavOutcome =
  /** The viewport now begins at a recorded command. */
  | { kind: "moved" }
  /** There are commands to move between, but none past the viewport in that direction. */
  | { kind: "at-end" }
  /** Nothing has been recorded in this pane yet, and something still might be. */
  | { kind: "no-marks" }
  /** Nothing will be recorded: this pane's shell runs without Tervin's hook. */
  | { kind: "no-integration"; reason: string };

/**
 * Move the viewport to the previous or next command start.
 *
 * The target is a marker's line, and a marker is registered when the Block engine
 * reports the command started — so it names the row output began on rather than the row
 * the command was typed on, and it is as close to the command as this pane can honestly
 * get. `sticky.ts` reads the same lines the same way, so the header and the keystroke
 * agree about where a command begins even when both are a row out.
 *
 * Returns rather than notifies. Whether an outcome deserves a notice is a question
 * about the workspace — one notice for the pane, not one per keystroke — and that
 * belongs with the caller that owns the notice list.
 */
export function goToBlock(paneId: string, forward: boolean): BlockNavOutcome {
  const handles = handlesByPane.get(paneId);
  // No terminal is mounted for this pane, so nothing has been recorded in it. Reported
  // as an empty pane rather than as a missing hook: there is no evidence of either.
  if (!handles || handles.disposed) return { kind: "no-marks" };

  const lines = handles.marks.map((m) => m.marker.line);
  const target = nextMarkLine(lines, handles.term.buffer.active.viewportY, forward);
  if (target !== null) {
    handles.term.scrollToLine(target);
    return { kind: "moved" };
  }

  // Live markers, just none in that direction: the user is at the first or last command
  // and the screen already says so.
  if (lines.some((line) => line >= 0)) return { kind: "at-end" };

  return handles.noBlocksReason
    ? { kind: "no-integration", reason: handles.noBlocksReason }
    : { kind: "no-marks" };
}

/** Whether Tervin would have seen a command start in this pane. */
export type PaneObservability =
  /** A shell is running with Tervin's hook installed: a command start leaves a record. */
  | { kind: "observed" }
  /** A shell is running without it, so a command running there leaves no trace at all. */
  | { kind: "unobserved"; reason: string }
  /** No shell has started here yet, so there is nothing to have missed. */
  | { kind: "no-shell" };

/**
 * What this pane can honestly say about whether something is still running in it.
 *
 * Command starts are all Tervin has. There is no foreground-process knowledge anywhere
 * in the product — no `tcgetpgrp`, no process table — so the honest question is not
 * "is a process running" but "would this pane have seen one start", and the answer has
 * three values rather than two.
 *
 * `backendPaneId` is what separates the last two, and it is exact rather than
 * approximate: the spawn's `.then` sets it and reads `integration_installed` in the same
 * callback, so an id means the shell has answered and a null one means no shell has
 * started — a pane whose spawn is still in flight, whose spawn failed, or that has never
 * been on screen. None of those can be running a command the user typed.
 */
export function paneObservability(paneId: string): PaneObservability {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed || !handles.backendPaneId) return { kind: "no-shell" };
  return handles.noBlocksReason
    ? { kind: "unobserved", reason: handles.noBlocksReason }
    : { kind: "observed" };
}

/**
 * Which renderers the live panes are actually drawing with.
 *
 * Distinct modes, read from the panes that exist right now rather than from a record
 * that would have to be cleaned up — a disposed pane is already out of the map. Usually
 * one entry; two is a real state rather than a defensive one, because a pane that loses
 * its WebGL context drops to the DOM renderer on its own while its siblings do not.
 *
 * Empty before the first pane has mounted, which is the only honest answer then:
 * `chooseRenderer` says what would be attempted, not what survived attempting it.
 */
export function attachedRenderers(): RendererMode[] {
  const seen = new Set<RendererMode>();
  for (const handles of handlesByPane.values()) {
    if (!handles.disposed) seen.add(handles.renderer);
  }
  return [...seen];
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
  // The bordered element, which is the terminal's container rather than xterm's own
  // host: marking the host would put the line inside the padding, across the output.
  const surfaceRef = useRef<HTMLDivElement | null>(null);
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
  const markPaneBell = useWorkspace((s) => s.markPaneBell);
  const setPaneCwd = useWorkspace((s) => s.setPaneCwd);
  const setPaneTitle = useWorkspace((s) => s.setPaneTitle);
  const noteBlockStarted = useWorkspace((s) => s.noteBlockStarted);
  const clearRunningBlocks = useWorkspace((s) => s.clearRunningBlocks);
  const requestClipboardWrite = useWorkspace((s) => s.requestClipboardWrite);
  const noteClipboardReadRefused = useWorkspace((s) => s.noteClipboardReadRefused);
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
    });

    const fit = new FitAddon();
    const search = new SearchAddon();
    term.loadAddon(fit);
    term.loadAddon(search);
    const serialize = new SerializeAddon();
    term.loadAddon(serialize);
    // Unicode 11 widths: without it, CJK and emoji misalign the whole grid.
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = "11";

    // Renderer selection.
    //
    // WebGL is what keeps a streaming log at frame rate, but it drives a real GPU
    // driver from inside a system webview and can take the whole web content
    // process down with it — a failure no `catch` here can see, because there is
    // no exception, just a dead process and a blank window.
    //
    // So the attempt is recorded durably, below, before anything is constructed. If
    // this run never paints, the next launch reads that record and steps down to a
    // safer renderer. See lib/renderer for the full reasoning.
    //
    // Asked once and held: the image addon below turns on the same answer, and two
    // calls would read as two independent decisions to anyone changing either.
    const { mode: rendererMode, reason: rendererReason } = chooseRenderer();

    // Sixel and iTerm2 inline images. Skipped on the DOM renderer, where the
    // addon has no canvas to composite into and is the likely crash suspect
    // anyway if we got here by falling back.
    try {
      if (rendererMode !== "dom") term.loadAddon(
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

    markRendererAttempt(rendererMode);

    // What is drawing, as opposed to what was asked for. Starts at the renderer that
    // needs no addon, so a failure on every branch below leaves it stating the truth
    // rather than the intent.
    let attached: RendererMode = "dom";

    if (rendererMode === "webgl") {
      try {
        const webgl = new WebglAddon();
        // Context loss is recoverable and distinct from a crash: drop the addon
        // and let the DOM renderer take over for this pane.
        webgl.onContextLoss(() => {
          webgl.dispose();
          // The pane keeps drawing, through xterm's built-in renderer — so what it is
          // using has changed and Settings must stop saying WebGL. Read back out of
          // the map rather than closed over, because `handles` is built below this.
          const live = handlesByPane.get(paneId);
          if (live) live.renderer = "dom";
        });
        term.loadAddon(webgl);
        attached = "webgl";
      } catch {
        try {
          term.loadAddon(new CanvasAddon());
          attached = "canvas";
        } catch {
          // The DOM renderer stays active: slower, still correct.
        }
      }
    } else if (rendererMode === "canvas") {
      try {
        term.loadAddon(new CanvasAddon());
        attached = "canvas";
      } catch {
        // As above.
      }
    }
    // "dom" needs no addon; it is xterm's built-in renderer.

    if (rendererReason) {
      pushNotice(rendererReason);
    }

    const handles: Handles = {
      term,
      fit,
      search,
      serialize,
      // One marker per command start, so the viewport can be mapped back to a command —
      // by the sticky header below and by ⌘↑/⌘↓ from outside.
      marks: [],
      noBlocksReason: null,
      renderer: attached,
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

    // ------------------------------------------------------------------- bell
    //
    // xterm parses the BEL and does nothing with it beyond firing this; the byte
    // itself reaches here untouched from the PTY, which `pty_roundtrip.rs` asserts.
    //
    // The attribute is toggled directly rather than held in React state. A bell is a
    // discrete event and this is the one thing in a pane that changes on the scale of
    // a frame — a `useState` here would rerender the pane, and its whole subtree,
    // twice per ring.
    let bellTimer: number | null = null;
    const bellSub = term.onBell(() => {
      if (handles.disposed) return;
      const a = appearanceRef.current;
      if (a.audibleBell) soundBell();
      if (!a.visualBell) return;

      const surface = surfaceRef.current;
      if (surface) {
        surface.setAttribute("data-bell", "");
        // Restarted, not stacked: a program ringing three times in quick succession
        // should leave one mark that outlives the last ring, not three timers racing
        // to clear an attribute the others still want.
        if (bellTimer !== null) clearTimeout(bellTimer);
        bellTimer = window.setTimeout(() => {
          bellTimer = null;
          surface.removeAttribute("data-bell");
        }, BELL_PULSE_MS);
      }
      // The store decides whether this deserves a marker on the tab; the pane knows it
      // rang but not whether anyone is looking at it.
      markPaneBell(paneId);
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
          // Kept as well as shown, because ⌘↑ and ⌘↓ have to be able to answer the same
          // question later. Stored as the finished sentence rather than the parts, so
          // the two paths raise one identical notice that `pushNotice` de-duplicates
          // instead of two that say the same thing differently.
          handles.noBlocksReason =
            response.integration_note ??
            `Commands in this pane will not be captured as Blocks: Tervin has no shell hook for ${
              response.shell ?? "this shell"
            }.`;
          pushNotice(handles.noBlocksReason);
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
        // This pane's renderer attached and drew, so the attempt it recorded above has
        // been survived. `main.tsx` clears the one the *first* pane sets, two frames
        // after mount — which was the whole of it, so a pane opened later (a new tab an
        // hour in) left its marker behind, and the next launch read that as a crash and
        // stepped down to a slower renderer that nothing had gone wrong with. The pane
        // that writes the marker is the one that can say it survived.
        //
        // There is one key for the whole app, so two panes coming up in the same pair of
        // frames can have the first's clear cover the second's mark. That window is two
        // frames wide and the cost of losing it is one missed step-down on a machine that
        // is about to crash again on the next launch anyway; a marker per pane would close
        // it, and is a larger change than this.
        clearRendererAttempt();
        startPane();
      });
    });

    /** The command owning the top visible line, or null when its own line is visible. */
    const recomputeSticky = () => {
      if (handles.disposed) return;
      setSticky(
        stickyCommandFor(
          handles.marks.map((m) => ({ line: m.marker.line, command: m.command })),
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
      // The one place both pane ids are known, which is why the running registry is fed
      // from here rather than from App: `block.pane_id` is the id the *backend* made in
      // `pty_spawn`, and the store keys panes by the id the UI made before the shell
      // existed. A registry keyed by the wrong one marks no tab and lists no row.
      //
      // Outside the write callback below, because the registry does not care where the
      // command landed on screen — only that it started, which is now.
      noteBlockStarted(paneId, block.id, block.command);
      // Registered inside a write callback, not immediately. `term.write` is buffered, so
      // at the moment this event arrives the bytes that moved the cursor to the command's
      // line may not have been applied yet, and the marker would land a line or two off.
      term.write("", () => {
        if (handles.disposed) return;
        const marker = term.registerMarker(0);
        if (!marker) return;
        handles.marks.push({ marker, command: block.command });
        marker.onDispose(() => {
          const i = handles.marks.findIndex((m) => m.marker === marker);
          if (i >= 0) handles.marks.splice(i, 1);
        });
        // Bounded independently of xterm's own disposal, so a session that never scrolls
        // cannot accumulate markers without limit.
        if (handles.marks.length > 500) {
          handles.marks.splice(0, handles.marks.length - 500);
        }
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

    // The program in this pane naming itself, through OSC 0 or OSC 2.
    //
    // Here for the reason spelled out above `pane://cwd`, which is the only reason:
    // the payload names the pane by the backend's id and the store keys panes by the
    // UI's, and this component is the one place that holds both. Already de-duplicated
    // by the Block builder, so this fires on a real change rather than on every prompt.
    const titleUnlisten = api.on<{ paneId: string; title: string }>(
      "pane://title",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId) return;
        setPaneTitle(paneId, payload.title);
      },
    );

    // A program in this pane asking to write the system clipboard, through OSC 52.
    //
    // Here for the reason `pane://cwd` is — the payload names the backend's pane id and
    // the store keys panes by the UI's — and for one more that matters to this event in
    // particular: the question is about *this* pane's program, so a request raised by a
    // pane that has gone should never be answerable, and a listener that lives with the
    // pane is what makes that true without any extra bookkeeping.
    const clipboardUnlisten = api.on<api.ClipboardWriteRequest>(
      "clipboard://requested",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId) return;
        requestClipboardWrite({
          paneId,
          host: payload.host,
          selection: payload.selection,
          text: payload.text,
          bytes: payload.bytes,
        });
      },
    );

    // And a program asking to *read* it, which is refused every time. Surfaced rather
    // than dropped so the program's wait has a stated reason; nothing is sent back.
    const clipboardReadUnlisten = api.on<api.ClipboardReadRefusal>(
      "clipboard://read-refused",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId) return;
        noteClipboardReadRefused(payload.host);
      },
    );

    const exitUnlisten = api.on<{ paneId: string; exitCode: number | null }>(
      "pane://exited",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId) return;
        markPaneExited(paneId, payload.exitCode);
        // The backend closes an open Block through `on_session_end`, so `block://finished`
        // is on its way — but a shell killed from outside can lose the race, and a pane
        // whose Block never opened has nothing coming at all. Either way the command in
        // this pane is not running, and saying so here costs nothing when the finish
        // arrives as well.
        clearRunningBlocks(paneId);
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
      bellSub.dispose();
      // The element is about to go; a timer left running would clear an attribute on a
      // detached node, which is harmless, and would hold the node until it fired, which
      // is not.
      if (bellTimer !== null) clearTimeout(bellTimer);
      dataSub.dispose();
      binarySub.dispose();
      resizeSub.dispose();
      scrollSub.dispose();
      resizeStickySub.dispose();
      void startedUnlisten.then((un) => un());
      term.textarea?.removeEventListener("paste", onPaste);
      void cwdUnlisten.then((un) => un());
      void titleUnlisten.then((un) => un());
      void clipboardUnlisten.then((un) => un());
      void clipboardReadUnlisten.then((un) => un());
      void exitUnlisten.then((un) => un());
      if (handles.backendPaneId) void api.ptyClose(handles.backendPaneId).catch(() => {});
      // The close above kills the shell, and the `pane://exited` that follows arrives
      // after this listener is gone. Nothing this pane started is still observable.
      clearRunningBlocks(paneId);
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
    if (active && !blocked) {
      term.focus();
    } else {
      // Explicitly given up rather than left to the browser. A pane now stays mounted
      // when its tab is hidden and when another surface is up, and `active` going false
      // is the only signal that arrives in every one of those cases. Relying on
      // `display: none` to drop focus would make typing in the History search box a
      // question about which engine is underneath. Blurring something that does not
      // hold focus is a no-op, so this costs nothing in the ordinary pane switch.
      term.blur();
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
      ref={surfaceRef}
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
