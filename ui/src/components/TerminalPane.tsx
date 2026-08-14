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
 * Double-click by word and triple-click by line are xterm's own, configured
 * through `wordSeparator` — Tervin chooses what counts as a word there, it does
 * not implement the selecting. The one selection Tervin does perform is the
 * Option-click expansion below, which widens to a smart-selection kind and has no
 * xterm equivalent; it asks the terminal for the same `wordSeparator` when it
 * falls back to a word, so the two cuts cannot drift apart.
 *
 * WHAT IS TYPED AT THE PROMPT IS READ OFF THE SCREEN, never accumulated from
 * keystrokes. `onData` is not the command line: pressing Up recalls a line Tervin
 * never saw a character of, and Ctrl-A followed by Ctrl-K rewrites one without
 * producing any typed characters either. Both desynchronise a keystroke buffer
 * permanently and silently. So the shell's own OSC 133;B records a marker and a
 * column, and `currentLine` slices the row between that column and the live cursor.
 *
 * The position is taken **from inside xterm's parser**, through an OSC handler, and
 * that is load-bearing rather than incidental. The marker and the text typed after it
 * routinely arrive in one PTY chunk — run `sleep 5`, type while it runs, and when the
 * prompt returns zsh writes `PS1` and ZLE's redraw of the type-ahead in a single
 * write — so a column read once the write queue has drained is a column past the text
 * it was supposed to start before. `currentLine` then answers `""` for a prompt that
 * visibly reads `git commit -`, or worse returns the tail of it and completes the
 * wrong word. A parser callback fires where the sequence sits in the stream, so the
 * cursor is where the shell left it and nothing after the marker has been applied yet.
 *
 * That reads exactly one row. A command continued with `\` or held open by an
 * unclosed quote spans several, and `currentLine` answers null for it rather than
 * returning the fragment under the cursor. A shell that never sends 133;B — bash,
 * whenever the user's rc files set `PS1` after Tervin's hook appended the marker to
 * it — has no recorded position at all, and answers null for the life of the pane.
 * Both are limitations to state, not to guess around.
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
import {
  describeError,
  overlayOpen,
  paneAppearance,
  useWorkspace,
  type Appearance,
} from "../lib/store";
import {
  KIND_NOUNS,
  expandSelection,
  findLinks,
  pasteNeedsConfirmation,
  type Expansion,
  type LinkMatch,
} from "../lib/links";
import { endPaneMove, paneIsMoving } from "../lib/panemove";
import { RemoteIntegration, loadableShell, supportedShell } from "./RemoteIntegration";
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
   * Where the shell finished drawing its most recent prompt, or null.
   *
   * The marker is xterm's, so it follows its row through scrolling and reflow and
   * disposes itself when the row leaves scrollback. The column is a plain number and
   * does not follow anything — but a reflow narrow enough to invalidate it has also
   * pushed the typed text onto a second row, and `currentLine` answers null there
   * because the cursor is no longer on the marker's row.
   *
   * One entry, not a list: the previous prompt's line has been submitted and is no
   * longer being edited, so nothing would ever read it.
   */
  prompt: { marker: IMarker; col: number } | null;
  /**
   * Why this pane is not recording command boundaries, in the words it already used,
   * or null.
   *
   * Null covers two different states — nothing has said Blocks are off, and the shell
   * has not answered yet — and they must not be reported as one: a pane that has not
   * answered has no evidence either way, so it is not told that Blocks are off.
   *
   * Live rather than fixed at spawn, which is the whole of slice 04.3. `pty_spawn`
   * sets the first value, `pane://integration` replaces it the moment a command hands
   * the prompt somewhere the hook does not reach, and evidence of a boundary — a
   * `reporting` state, or a Block that actually formed — takes it away again. It used
   * to be written once inside the spawn's `.then` and never touched, so ⌘↑ and the
   * tab-close question both answered with whatever had been true when the pane opened.
   *
   * The store carries the same sentence for the status rail. This copy exists because
   * `goToBlock` and `paneObservability` are called from the keymap, outside React, and
   * a store read there would mean subscribing a pane to its own reason.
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
  /**
   * Start a session in this pane, for a pane whose own has ended.
   *
   * Held here rather than closed over by the mount effect for the reason `term` is:
   * `reconnectPane` is called from a button that is not inside that effect, and on
   * the far side of a detach the effect runs again — so this is reassigned on every
   * mount and always points at the terminal the pane is actually using.
   */
  respawn: (() => void) | null;
  /**
   * This pane's history has been written and its shell asked for.
   *
   * Both happen once per shell, not once per mount — see `startPane`, which is the only
   * thing that sets it.
   */
  started: boolean;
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
 * How long a command stored with a launch configuration waits for a prompt.
 *
 * A login shell that sources a large `.zshrc` — nvm, a version manager, a completion
 * cache being rebuilt — regularly takes a second or two to draw its first prompt, and a
 * cold machine takes longer, so anything under a few seconds would report a shell that
 * was simply slow. Five seconds is well past that, which makes a prompt that has not
 * arrived by then a shell that does not report one at all: bash whose rc files set
 * `PS1` after Tervin's hook appended the marker to it, or a program started in place of
 * a shell.
 *
 * It is a deadline for *reporting*, never for writing. What happens on expiry is a
 * sentence naming the command, because typing it blind is the one outcome that could
 * put a stored line somewhere the user cannot see it — see `typeStoredCommand`.
 */
export const PROMPT_WAIT_MS = 5000;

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

/**
 * What is currently typed at this pane's prompt, read off the screen.
 *
 * Null, not `""`, whenever the answer would be a guess. There are four such cases and
 * each is a real state rather than a defensive one:
 *
 * - no prompt has been reported, so this shell either has not drawn one yet or never
 *   sends OSC 133;B at all — see the module comment;
 * - the prompt's row has been trimmed out of scrollback, which disposes its marker;
 * - a full-screen program is running, and the normal buffer's row numbers say nothing
 *   about what the alternate screen is drawing;
 * - the cursor has left the prompt's row, which is a wrapped or continued command line.
 *   Slicing to `cursorX` on the row the prompt started on would return a fragment of a
 *   different line, and returning a fragment as if it were the command is worse than
 *   returning nothing.
 *
 * `""` is a real answer and means an empty prompt.
 *
 * Nothing is trimmed. `git ` and `git` are different questions — one completes
 * subcommands and the other completes command names — and the slice already ends at
 * the cursor, so everything inside it is a cell the shell drew.
 */
export function currentLine(paneId: string): string | null {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return null;
  const prompt = handles.prompt;
  if (!prompt) return null;

  const buffer = handles.term.buffer.active;
  if (buffer.type !== "normal") return null;
  if (buffer.baseY + buffer.cursorY !== prompt.marker.line) return null;

  const row = buffer.getLine(prompt.marker.line);
  if (!row) return null;
  if (buffer.cursorX <= prompt.col) return "";
  return row.translateToString(false, prompt.col, buffer.cursorX);
}

/** Type text into a pane without submitting it. */
export function writeToPane(paneId: string, text: string): void {
  const handles = handlesByPane.get(paneId);
  if (!handles?.backendPaneId) return;
  void api.ptyWrite(handles.backendPaneId, new TextEncoder().encode(text));
}

/**
 * Start a new session in a pane whose own has ended.
 *
 * **This is not a reconnection**, and no copy in this file says it is. Tervin cannot
 * resume an SSH session: the far-side shell ended when `ssh` did, along with
 * everything that was running in it, and no protocol Tervin speaks can get it back.
 * What this does is run the pane's command again — a second `ssh`, a new shell on the
 * other end — into the same terminal, below the output of the session that ended.
 *
 * Refused for a pane that has not exited, and that refusal is why the store's
 * `exited` is the authority rather than the handle's `backendPaneId`: a live pane
 * given a second spawn would leave its first shell running with nothing reading it.
 *
 * Returns whether a spawn was sent, so a caller outside React can say why nothing
 * happened rather than appearing to do nothing.
 */
export function reconnectPane(paneId: string): boolean {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed || !handles.respawn) return false;
  if (!useWorkspace.getState().panes[paneId]?.exited) return false;
  // The session that ended. Cleared before the spawn so `startPty`'s own guard lets
  // it through, and so a late event naming the old session is ignored rather than
  // acted on as though it were about the new one.
  handles.backendPaneId = null;
  // The reason belonged to that session too. A second `ssh` reaches a shell that was
  // started again and may answer differently, and carrying the sentence across would
  // have the pane describing a process that no longer exists.
  withdrawNoBlocks(paneId);
  handles.respawn();
  return true;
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
 * Withdraw a pane's reason for recording no command boundaries.
 *
 * Called only where a boundary has actually been observed, or where the session the
 * reason belonged to has ended — never on a timer, and never because a state looked
 * ambiguous. The notice goes with it: a sentence saying Blocks are not forming, left on
 * the rail while they are, is worse than never having said it. Withdrawn rather than
 * dismissed, so nothing records it as read and the pane may raise it again the moment
 * it is true again.
 */
function withdrawNoBlocks(paneId: string): void {
  // The sheet goes with the sentence, and before the early return below: the offer
  // outlives the state that raised it otherwise. `ssh build-server bash -c 'make'`
  // used to reach `unreported` while the build ran and return to `reporting` when it
  // finished, and only the sentence was taken back — leaving a modal question about
  // installing a hook on a host nobody was sitting on, whose answer is then written
  // down against that host for ever.
  useWorkspace.getState().withdrawRemoteIntegration(paneId);

  const handles = handlesByPane.get(paneId);
  if (!handles || handles.noBlocksReason === null) return;
  const reason = handles.noBlocksReason;
  handles.noBlocksReason = null;
  useWorkspace.getState().setPaneNoBlocks(paneId, null);

  // One notice can be the answer for more than one pane: `pushNotice` de-duplicates by
  // text, and two panes that ran the same command produce the same sentence. Taking it
  // back while another of them is still in that state would remove the only line on
  // screen about a pane that still cannot see.
  for (const other of handlesByPane.values()) {
    if (!other.disposed && other.noBlocksReason === reason) return;
  }
  useWorkspace.getState().clearNotice(reason);
}

/**
 * What a pane says when its prompt has gone somewhere the hook does not reach.
 *
 * States the evidence and stops there. "`docker exec -it api sh` is running and no
 * prompt marks have arrived from inside it" is two things Tervin watched happen; "this
 * image has no shell integration" would be a conclusion about a filesystem it has never
 * read. The command is the shell's own report of what was submitted, quoted as typed,
 * because that is what the person will recognise and what they would have to leave.
 *
 * The SSH expansion is appended only where the user's own config named one, and is
 * attributed to the file rather than presented as a machine that answered: an alias is
 * worth expanding precisely because `ssh build-server` does not say which host that is.
 */
function noBlocksSentence(event: api.PaneNestedEvent): string {
  const resolved =
    event.kind === "ssh" && event.target && event.configuredTarget
      ? ` \`~/.ssh/config\` resolves ${event.target} to ${event.configuredTarget}.`
      : "";
  return `Blocks are not forming in this pane: \`${event.command}\` is running and no prompt marks have arrived from inside it.${resolved}`;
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

// -------------------------------------------------------- selection expansion

/** A widened span in a pane's buffer: what to select, and the row it sits on. */
interface PointerSpan {
  /**
   * The buffer row, counted from the top of scrollback rather than the top of the
   * screen — which is the coordinate `term.select` takes and the one the link provider
   * already works in.
   */
  row: number;
  expansion: Expansion;
}

/**
 * What is under a pointer, widened to the unit around it.
 *
 * The cell is derived from `.xterm-screen` and the grid size. xterm measures its own
 * cell precisely and does not expose the measurement, so this divides the element that
 * holds exactly `cols × rows` cells by `cols` and `rows` — the same number by
 * construction, and derived only from the public API. Null when the pane has not been
 * laid out yet: there is no cell to point at, and dividing by a zero-width box would
 * produce one anyway.
 *
 * String index and buffer column are the same number only while the line is
 * single-width. A line of CJK or emoji widens each cell to two, so an expansion there
 * lands a column or two off — the link provider maps its ranges the same way and is off
 * by the same amount, which is why the two at least agree. Fixing it is one shared
 * mapping, and it belongs with whichever of the two is changed next.
 */
function expandAtPointer(paneId: string, clientX: number, clientY: number): PointerSpan | null {
  const term = handlesByPane.get(paneId)?.term;
  const screen = term?.element?.querySelector(".xterm-screen");
  if (!term || !screen) return null;

  const rect = screen.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const cellWidth = rect.width / term.cols;
  const cellHeight = rect.height / term.rows;

  const column = clamp(Math.floor((clientX - rect.left) / cellWidth), 0, term.cols - 1);
  const screenRow = clamp(Math.floor((clientY - rect.top) / cellHeight), 0, term.rows - 1);
  const row = term.buffer.active.viewportY + screenRow;
  const line = term.buffer.active.getLine(row);
  if (!line) return null;

  return {
    row,
    expansion: expandSelection(
      line.translateToString(true),
      column,
      // The terminal's own separators, not the store's copy of them. This is the string
      // xterm cuts a double-click on, so asking it here is what keeps the two cuts
      // agreeing after a settings change that reached one and not the other.
      term.options.wordSeparator ?? "",
    ),
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/** Put a widened span on screen as the pane's selection. */
function selectSpan(paneId: string, span: PointerSpan): void {
  const term = handlesByPane.get(paneId)?.term;
  if (!term) return;
  const { start, end } = span.expansion;
  if (end <= start) {
    // A blank row has nothing to widen. Leaving an earlier selection lit would say the
    // click landed on it.
    term.clearSelection();
    return;
  }
  term.select(start, span.row, end - start);
}

// ------------------------------------------------------------------ component

interface ContextMenuState {
  x: number;
  y: number;
  selection: string;
  link: LinkMatch | null;
  /**
   * What Option-click at this position would have selected.
   *
   * Here because a modifier nobody is told about is a control that does nothing for
   * everyone who has not been told. The menu names the kind it found — "Select path" —
   * so the expansion is reachable without knowing the chord.
   */
  span: PointerSpan | null;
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
  // What this pane is drawn with, which is not always what the picker says twice over:
  // with "follow the system" on, the theme is whichever half the system is on, and a
  // pane opened from a terminal profile can override the theme and the font on top of
  // that. Subscribed field by field — three primitives — so zustand's identity
  // comparison is the right one and this re-renders only when one of them moves.
  const themeId = useWorkspace(
    (s) => paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]).themeId,
  );
  const fontFamily = useWorkspace(
    (s) => paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]).fontFamily,
  );
  const fontSize = useWorkspace(
    (s) => paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]).fontSize,
  );
  // The registry the three above are resolved *against*, subscribed to for its identity
  // rather than for anything read out of it. Saving an edit in the theme editor leaves
  // `themeId` exactly where it was and changes what that id resolves to, so a pane keyed
  // on the id alone keeps the old palette for ever. Replaced wholesale by
  // `registerCustomThemes`, never mutated, so identity is the right comparison — and it
  // moves on a save, a delete and the startup load, none of which is a per-frame event.
  const themeRegistry = useWorkspace((s) => s.customThemes);
  const cwd = useWorkspace((s) => s.panes[paneId]?.cwd);
  const threadId = useWorkspace((s) => s.panes[paneId]?.threadId ?? null);
  const program = useWorkspace((s) => s.panes[paneId]?.program ?? null);
  const paneArgs = useWorkspace((s) => s.panes[paneId]?.args);
  const paneEnv = useWorkspace((s) => s.panes[paneId]?.env);
  // The pane id this one is standing in for, set only by session restore. Read once at
  // mount rather than subscribed to: history is written before the shell starts and
  // must not be replayed if the value changes later.
  const restoreKey = useWorkspace((s) => s.panes[paneId]?.restoreKey ?? null);
  // What the connection strip below needs, and nothing else. Subscribed field by
  // field so a `cd` in another pane does not rerender this one.
  const remote = useWorkspace((s) => s.panes[paneId]?.remote ?? false);
  const exited = useWorkspace((s) => s.panes[paneId]?.exited ?? false);
  const exitCode = useWorkspace((s) => s.panes[paneId]?.exitCode ?? null);
  const connecting = useWorkspace((s) => s.panes[paneId]?.connecting ?? false);
  const markPaneExited = useWorkspace((s) => s.markPaneExited);
  const setPaneConnecting = useWorkspace((s) => s.setPaneConnecting);
  const markPaneRunning = useWorkspace((s) => s.markPaneRunning);
  const markPaneBell = useWorkspace((s) => s.markPaneBell);
  const setPaneCwd = useWorkspace((s) => s.setPaneCwd);
  const setPaneTitle = useWorkspace((s) => s.setPaneTitle);
  const noteBlockStarted = useWorkspace((s) => s.noteBlockStarted);
  const clearRunningBlocks = useWorkspace((s) => s.clearRunningBlocks);
  const requestClipboardWrite = useWorkspace((s) => s.requestClipboardWrite);
  const noteClipboardReadRefused = useWorkspace((s) => s.noteClipboardReadRefused);
  const setPaneNoBlocks = useWorkspace((s) => s.setPaneNoBlocks);
  const offerRemoteIntegration = useWorkspace((s) => s.offerRemoteIntegration);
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
  // Same reason: the mount effect below builds the terminal once and would otherwise
  // close over whichever appearance was in force on first render.
  const themeIdRef = useRef(themeId);
  themeIdRef.current = themeId;
  const fontRef = useRef({ fontFamily, fontSize });
  fontRef.current = { fontFamily, fontSize };

  // Same reason, for the one listener that has to make this pane the active one
  // itself. The mount effect runs once per pane and would otherwise close over
  // whichever `onFocus` the first render happened to pass.
  const onFocusRef = useRef(onFocus);
  onFocusRef.current = onFocus;

  const sendPaste = useCallback((text: string) => {
    const handles = handlesByPane.get(paneId);
    if (!handles?.backendPaneId) return;
    // Let xterm frame the paste: it adds the bracketed-paste markers when the
    // application has asked for them, which is the whole safety mechanism.
    handles.term.paste(text);
  }, [paneId]);

  // Create the terminal and its PTY exactly once per pane — and adopt the one this pane
  // already has when the mount is the far side of a move.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    /**
     * The terminal this pane already owns, when it has one.
     *
     * A pane is normally mounted once, so this is normally absent. It is present when
     * the pane was moved between tabs: React unmounts it under the tab it left and
     * mounts a fresh component under the tab it arrived in, while the terminal itself —
     * buffer, scrollback, marks, renderer and backend pane id — stays in the map, which
     * is exactly why the map lives outside React. Adopting it is what makes the move a
     * move rather than a close and a reopen. `lib/panemove.ts` holds the other half.
     */
    const readopted = handlesByPane.get(paneId);
    let handles: Handles;
    let term: Terminal;

    if (readopted) {
      handles = readopted;
      term = readopted.term;
      // The DOM node moves; xterm is not told, because nothing it owns is outside the
      // element it built. Reparenting rather than reopening: `term.open` would build a
      // second element and leave the buffer's renderer attached to the first.
      if (term.element) host.replaceChildren(term.element);
      // The same check the fresh path makes below, for the same class of mistake.
      if (host.childElementCount !== 1) {
        api.uiLog(
          "warn",
          `pane ${paneId}: host holds ${host.childElementCount} children after re-attach`,
        );
      }
    } else {
      const a = appearanceRef.current;
      term = new Terminal({
        allowProposedApi: true,
        cursorBlink: a.cursorBlink,
        cursorStyle: a.cursorStyle,
        // From the resolved pair rather than from `a`: a pane opened from a profile
        // that names a font is built with it, instead of being built with the
        // workspace's and corrected a microtask later.
        fontFamily: fontRef.current.fontFamily,
        fontSize: fontRef.current.fontSize,
        lineHeight: a.lineHeight,
        scrollback: a.scrollback,
        theme: toXtermTheme(findTheme(themeIdRef.current)),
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

      handles = {
        term,
        fit,
        search,
        serialize,
        // One marker per command start, so the viewport can be mapped back to a command —
        // by the sticky header below and by ⌘↑/⌘↓ from outside.
        marks: [],
        prompt: null,
        noBlocksReason: null,
        renderer: attached,
        backendPaneId: null,
        respawn: null,
        started: false,
        disposed: false,
      };
      handlesByPane.set(paneId, handles);
    }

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
    //
    // The decision to warn depends on whether the *application* enabled bracketed
    // paste — which xterm knows but does not act on. So the listener is Tervin's;
    // where it is attached is the part that makes it a gate.
    //
    // On `host`, in the capture phase. xterm registers its own `paste` handlers on
    // the terminal element and on the helper textarea during `open()`, and that
    // handler sends the text to the shell the instant it runs — it does not consult
    // `defaultPrevented`, and nothing after it can recall bytes already written. A
    // second listener on the textarea is registered later than xterm's and therefore
    // runs after it, which is where this used to be: the dialog appeared, correctly
    // worded, about a paste that had already executed. That is an observation wearing
    // the clothes of an approval, and the honesty rule names it specifically.
    //
    // The capture pass reaches an ancestor before either listener on the target, so
    // this placement is the one that lets `stopPropagation` actually stop something.
    // `terminal-paste.dom.test.tsx` asserts the ordering rather than the attachment,
    // because the attachment is only interesting for what it prevents.
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text") ?? "";
      if (!text) return;
      const verdict = pasteNeedsConfirmation(text, term.modes.bracketedPasteMode);
      if (!verdict.needed) return;
      event.preventDefault();
      // Stops the event reaching xterm at all. `preventDefault` alone would not:
      // xterm's handler ignores it and writes regardless.
      event.stopPropagation();
      setPasteConfirm({ text, reason: verdict.reason ?? "", lines: verdict.lines });
    };
    host.addEventListener("paste", onPaste, true);

    // ------------------------------------------------- selection expansion
    //
    // Option-click widens the click into the thing it is inside: the smart-selection
    // kind under the pointer, else the word, else the line. Double-click by word and
    // triple-click by line are xterm's own and are untouched — this is the rung between
    // them, the one that knows `src/main.rs:42:8` is one location rather than a word, a
    // number and another number.
    //
    // On `host` in the capture phase, for the reason paste is: xterm's listeners are on
    // the terminal element, and the first thing its selection service does with a
    // mousedown is start a selection at that cell, which would overwrite this one on the
    // same event. Stopping it there also settles the chord's other meaning — xterm's
    // alt-click-moves-cursor runs from a mouseup listener it only registers while
    // handling a mousedown of its own, so a mousedown it never sees cannot move the
    // shell's cursor as well. One gesture, one result.
    //
    // `preventDefault` and `focus` are the first two things xterm's own handler does and
    // they are repeated here because it no longer runs: without them the click moves
    // focus to the document body and the next keystroke never reaches the shell.
    const onExpandClick = (event: MouseEvent) => {
      if (!event.altKey || event.button !== 0) return;
      // A program that has asked for mouse reporting owns the mouse. Taking its clicks
      // would be Tervin deciding what Option-click means inside vim.
      if (term.modes.mouseTrackingMode !== "none") return;
      const span = expandAtPointer(paneId, event.clientX, event.clientY);
      // Nothing resolved — a pane with no measured geometry. The click goes on to xterm
      // and behaves as it always has rather than being swallowed here.
      if (!span) return;
      event.preventDefault();
      event.stopPropagation();
      selectSpan(paneId, span);
      term.focus();
      // The half `term.focus()` cannot do. React 19 delegates `mousedown` at the root
      // container in the bubble phase, so the `stopPropagation` above — thrown during
      // capture, on a descendant — stops the surface's own `onMouseDown={onFocus}` from
      // ever running. The keyboard moved to this pane's textarea and `activePaneId` did
      // not follow it: two panes side by side, Option-click in the inactive one, and
      // your typing goes to the pane you clicked while ⌘W closes the other one and kills
      // its shell. Called directly rather than by letting the event through, because
      // letting it through is what hands the click to xterm.
      onFocusRef.current();
    };
    host.addEventListener("mousedown", onExpandClick, true);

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

    /**
     * Ask for a shell.
     *
     * `again` is the reconnect path: same pane, same terminal, a second session. It
     * differs only in what it says and in the state it sets, because everything else
     * about starting a session is identical and two spawn call sites would drift.
     *
     * The arguments are read from the pane's own record at the moment of the spawn
     * rather than from this effect's closure. The effect is keyed on `paneId` alone —
     * it must be, or a font change would kill the shell — so its captured `cwd` is
     * the directory the pane was opened in, and a reconnect an hour later would start
     * somewhere the user left long ago.
     */
    const startPty = (again = false) => {
      if (handles.disposed || handles.backendPaneId) return;
      const pane = useWorkspace.getState().panes[paneId];

      if (again) {
        setPaneConnecting(paneId, true);
        // Said in the terminal as well as in the banner. The scrollback above belongs
        // to a session that has ended, and nothing on screen would otherwise mark
        // where the old one stopped and the new one began.
        term.writeln(
          "\r\n\x1b[90m[starting a new session — the one above has ended and is not resumed]\x1b[0m",
        );
      }

      void api
      .ptySpawn(
        {
          cwd: pane?.cwd ?? cwd ?? null,
          cols: term.cols,
          rows: term.rows,
          // Absent for a plain shell; set for SSH, tmux, serial and agent panes.
          program: pane?.program ?? program,
          args: pane?.args ?? paneArgs ?? [],
          env: pane?.env ?? paneEnv ?? [],
          thread_id: threadId,
        },
        (bytes) => {
          if (!handles.disposed) term.write(bytes);
        },
      )
      .then((response) => {
        handles.backendPaneId = response.pane_id;
        // A session is running here again, so the pane stops reporting the exit it
        // was showing. A no-op on a first spawn, which is why it is safe to do here
        // rather than only on the reconnect path.
        markPaneRunning(paneId);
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
          // Shown in the rail whatever this pane was opened as. A pane running `ssh` to
          // a host with no hook is the case 04.4 exists for, and it is the one case that
          // sends no runtime signal at all: nothing local ever brackets a command there,
          // so `pane://integration` never fires and this sentence is the only thing that
          // will ever be said. Silence would be the defect.
          setPaneNoBlocks(paneId, handles.noBlocksReason);
          // The notice is louder and is kept for the surprise. A shell Tervin launched
          // and could not inject into is one — the user asked for a shell and did not
          // get the product's main feature. A pane opened to run `ssh`, tmux or an agent
          // is not: Tervin declined to reconfigure something that is not its shell, the
          // rail says so, and the far side may load a hook of its own within one
          // command, at which point all of this is withdrawn.
          if (!(pane?.program ?? program)) pushNotice(handles.noBlocksReason);
        }
      })
      .catch((e) => {
        // The request has been answered, badly. Left as "Connecting" the pane would
        // wait for something that is not coming.
        setPaneConnecting(paneId, false);
        term.writeln(`\x1b[31mCould not start a shell: ${String(e)}\x1b[0m`);
      });
    };

    // Reassigned on every mount, so a pane that moved between tabs reconnects into
    // the terminal it is drawn in now.
    handles.respawn = () => startPty(true);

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
     *
     * On the handle rather than in this closure, because it has to outlive the component:
     * a pane that is re-parented gets a second mount, and both halves matter. Starting
     * again would print the restored history a second time and spawn a shell nothing
     * reads from; not starting at all would leave a pane detached in its first two frames
     * with no shell forever.
     */
    const startPane = () => {
      if (handles.disposed || handles.started) return;
      handles.started = true;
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
        //
        // Skipped when this mount adopted a terminal: no attempt was recorded here, and
        // clearing is not scoped to a pane — an adopted pane clearing the key would erase
        // a marker some *other* pane wrote seconds ago and has not survived yet.
        if (!readopted) clearRendererAttempt();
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
      // A Block formed here, which is the strongest evidence there is that something in
      // this pane marks command boundaries — stronger than any reason there was to
      // expect none, including the one `pty_spawn` left on a pane opened to run `ssh`.
      // Needed as well as `pane://integration`, because that event fires only on a
      // *change* and the builder starts in `reporting`: a pane whose far side has the
      // hook all along never sends one, and would otherwise keep the spawn's sentence
      // for the rest of the session.
      withdrawNoBlocks(paneId);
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

    // What this pane can see of the shell at its prompt, as it changes.
    //
    // Here for the reason spelled out above `pane://cwd`, and it is the same reason
    // exactly: the payload names the backend's pane id, the store keys panes by the
    // UI's, and this component is the one place holding both.
    //
    // This is what makes the pane's answer live. Before it, `noBlocksReason` was
    // written once in the spawn's `.then` and never touched again, so a pane that typed
    // `docker exec -it api sh` went on reporting whatever had been true when it opened
    // — and ⌘↑ and the tab-close question inherited that, because both read the same
    // field.
    const integrationUnlisten = api.on<api.PaneIntegrationEvent>(
      "pane://integration",
      (payload) => {
        if (handles.disposed || payload.paneId !== handles.backendPaneId) return;

        if (payload.state === "reporting") {
          // A mark arrived from a shell that is actually running, which is evidence and
          // outranks every reason there was to expect none.
          withdrawNoBlocks(paneId);
          return;
        }

        // `entered` is a hypothesis about a command line and is deliberately not shown
        // as anything. `ssh build-server` may reach a host that loads the hook, and the
        // far side's first mark corrects it before anyone had to guess; meanwhile the
        // command it names is already listed as running, so the tab-close question has
        // it either way. Only `unreported` is backed by bytes that came back without a
        // mark, and only `unreported` is said out loud.
        if (payload.state !== "unreported") return;

        handles.noBlocksReason = noBlocksSentence(payload);
        setPaneNoBlocks(paneId, handles.noBlocksReason);
        // The same sentence the rail carries, so the two cannot drift, and one entry
        // however many times the state is re-entered — `pushNotice` drops a repeat.
        //
        // Withheld from a pane that was opened to run the handoff, on the same rule the
        // spawn above applies and for the same reason: a shell that stopped reporting
        // mid-session is a surprise, and an SSH pane the user opened deliberately is
        // not. The rail still says it, and where an install would help the sheet below
        // is louder than any notice.
        // Read now rather than closed over: a pane's program is settled before its
        // first byte, but this handler outlives the spawn that set it.
        const openedOn = useWorkspace.getState().panes[paneId]?.program ?? program;
        if (!openedOn) pushNotice(handles.noBlocksReason);

        // And, where there is something to be done about it, the offer to do it.
        //
        // Raised from the confirmed state and never from `entered`, so nothing is
        // offered on the strength of a command line that may yet reach a host with
        // the hook already loaded. A `kubectl exec` pod is gone at the next restart
        // and a `sudo -i` shell writes into another account's startup file, so
        // neither is offered anything; both keep the sentence above.
        //
        // A destination with no name is skipped as well: an answer is remembered
        // about a named host, and there is nothing to remember one about here.
        //
        // And so is a prompt the command line says is running a shell Tervin ships no
        // hook for — `docker exec -it api sh`. Installing zsh's hook there would not
        // make that prompt report anything, so the offer would be a control that
        // claims a capability by existing. A shell the line did *not* name is a
        // different case and is offered: `ssh build-server` may reach anything, and
        // the sheet asks rather than guessing.
        if (
          (payload.kind === "ssh" || payload.kind === "container") &&
          payload.target &&
          (payload.shell === null || supportedShell(payload.shell) !== null)
        ) {
          offerRemoteIntegration({
            paneId,
            kind: payload.kind,
            target: payload.target,
            configuredTarget: payload.configuredTarget,
            shell: payload.shell,
            command: payload.command,
          });
        }

        // A second shell on this machine is a different offer in the same sheet, and
        // a much smaller one: nothing is installed, nothing is written, and the hook
        // is already on this disk under this process's `TERM_PROGRAM`. One line
        // reads it back.
        //
        // Only when the command line said which shell it started, and only when that
        // shell is one a line can be handed to — see `loadableShell`. `nix-shell`
        // and a bare `su` name no shell, and guessing bash for them would type a
        // path into a prompt that may not be a POSIX shell at all.
        if (payload.kind === "subshell" && loadableShell(payload.shell)) {
          offerRemoteIntegration({
            paneId,
            kind: "subshell",
            // The shell, because a second shell names no destination and this is the
            // only thing "never ask about this again" could be about.
            target: payload.shell as string,
            configuredTarget: null,
            shell: payload.shell,
            command: payload.command,
          });
        }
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

    /**
     * How long a stored command waits for a prompt to be typed at.
     *
     * Cleared by the first OSC 133;B, and on expiry the command is reported rather than
     * written — a shell that has not reported a prompt is a shell Tervin cannot see the
     * command line of, so it cannot tell a `$` from `Password:`.
     *
     * Started here, with the terminal, rather than when the spawn answers: the wait the
     * user experiences begins when the pane appears, and the round trip that starts the
     * shell is part of what they are waiting through.
     */
    let promptWait: ReturnType<typeof setTimeout> | null =
      useWorkspace.getState().panes[paneId]?.pendingCommand
        ? setTimeout(() => {
            promptWait = null;
            const stored = useWorkspace.getState().panes[paneId]?.pendingCommand;
            if (!stored || handles.disposed) return;
            useWorkspace.getState().clearPendingCommand(paneId);
            pushNotice(
              `The shell in “${useWorkspace.getState().panes[paneId]?.title ?? paneId}” has ` +
                `not reported a prompt, so the command saved with this pane was not typed ` +
                `into it: ${stored}`,
            );
          }, PROMPT_WAIT_MS)
        : null;

    // The shell in this pane finishing a prompt, through its own OSC 133;B.
    //
    // Read out of the byte stream rather than out of a backend event, and the position
    // in the stream is the entire reason. A `pane://prompt` event crosses a different
    // transport from the bytes, so the only way to make it safe against xterm's write
    // queue was to wait for the queue to drain — which waits past the marker to the end
    // of everything already queued behind it. One PTY chunk regularly carries the
    // prompt *and* the redraw of whatever was typed while the last command ran, and the
    // column then lands after the typed text instead of before it. See the module
    // comment for what that does to `currentLine`.
    //
    // A parser handler has no such gap: it is called where the sequence sits, before
    // anything after it has been applied, so `cursorX` is the column the shell left the
    // cursor in. It also needs no pane id — this handler belongs to this pane's own
    // terminal — which removes the id-crossing this listener used to have to get right.
    //
    // What is recorded is a *position*, not any text. Nothing about the command line is
    // stored, sent, or accumulated — see the module comment for why reading the screen
    // is the only version of this that stays correct.
    const promptHandler = term.parser.registerOscHandler(133, (data) => {
      // `B` and nothing else. `A` says the prompt has *begun*, and for zsh the gap
      // between the two is where ZLE flushes typed input, so a column taken on `A`
      // names a place the shell is still writing to. `C` and `D` are about a command
      // that has started or finished, not about where typing begins.
      //
      // False, always: this is an observation, and returning true would tell xterm the
      // sequence has been consumed and stop anything else from ever seeing it.
      if (data !== "B" || handles.disposed) return false;
      // The previous prompt has been submitted; its marker would pin a row in
      // scrollback for something nothing reads.
      handles.prompt?.marker.dispose();
      handles.prompt = null;
      const marker = term.registerMarker(0);
      if (!marker) return false;
      const at = { marker, col: term.buffer.active.cursorX };
      handles.prompt = at;
      // xterm disposes a marker when its row is trimmed out of scrollback. Clearing
      // the reference is what turns that into `currentLine` answering null rather
      // than reading `line === -1`.
      marker.onDispose(() => {
        if (handles.prompt === at) handles.prompt = null;
      });
      typeStoredCommand();
      return false;
    });

    /**
     * A command a launch configuration saved with this pane, put on the prompt.
     *
     * Typed, never sent. The stored line was written when the arrangement was saved and
     * is read back on a machine that has moved on, so the last look at it belongs to
     * the person about to press Return — which is also why it goes onto a *prompt*
     * rather than into the PTY the moment the shell starts: bytes written before the
     * shell reads would land in whatever asks first, and a passphrase prompt is one of
     * the things that can ask first.
     *
     * Cleared from the record before the write, so a second prompt arriving in the same
     * chunk cannot type it twice.
     */
    function typeStoredCommand() {
      const stored = useWorkspace.getState().panes[paneId]?.pendingCommand;
      if (!stored) return;
      if (promptWait !== null) {
        clearTimeout(promptWait);
        promptWait = null;
      }
      useWorkspace.getState().clearPendingCommand(paneId);
      writeToPane(paneId, stored);
    }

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

    // A pane that arrived here already scrolled — into the middle of a build log, say —
    // has a header to draw, and this component's `sticky` starts empty. Computed once
    // rather than waiting for a scroll that may never come.
    if (readopted) recomputeSticky();

    return () => {
      /**
       * Is this pane going away, or moving?
       *
       * Two signals, and both are needed. The mark says a move was performed on this
       * pane; the workspace record says the pane still exists. The mark alone would let
       * a shell outlive a real close — `removePane` and `closeTab` delete the record
       * before React unmounts the component, so a pane that is genuinely gone always
       * fails the second test however many times it was moved before. The record alone
       * would keep every PTY open when the whole app unmounts, which is a state the
       * tests reach on every `cleanup()`.
       */
      const moving =
        paneIsMoving(paneId) && useWorkspace.getState().panes[paneId] !== undefined;

      // Everything below is bound to this DOM node and this React tree, so it goes
      // either way: the observer watches a host that is about to be removed, and the
      // subscriptions call setters belonging to a component that will not exist.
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
      host.removeEventListener("paste", onPaste, true);
      host.removeEventListener("mousedown", onExpandClick, true);
      void cwdUnlisten.then((un) => un());
      void integrationUnlisten.then((un) => un());
      void titleUnlisten.then((un) => un());
      // Synchronous, unlike the IPC subscriptions around it: a parser handler belongs to
      // the terminal, and a pane being moved keeps its terminal. Disposing it here is
      // what stops a re-mount from stacking a second handler on the same instance.
      promptHandler.dispose();
      // The pane may only be moving, and the mount on the other side starts its own.
      // Left running, this one would report a command the new mount is still waiting to
      // type.
      if (promptWait !== null) clearTimeout(promptWait);
      void clipboardUnlisten.then((un) => un());
      void clipboardReadUnlisten.then((un) => un());
      void exitUnlisten.then((un) => un());

      if (moving) {
        // Nothing below runs, and each line of it is a reason the naive version of this
        // feature killed the shell it was asked to move. `disposed` stays false, so PTY
        // output written during the gap still lands in the buffer instead of being
        // dropped. The terminal keeps its scrollback, its marks and its backend pane id,
        // and the map keeps pointing at it so the mount on the other side can adopt it.
        //
        // The `un()` calls above resolve a tick or two after the mount that follows has
        // registered its own listeners, so one event arriving inside that window is
        // handled twice. It is bounded by an IPC round trip and its cost is a duplicated
        // marker for a Block that started during a detach; carrying the subscriptions
        // across the move instead would mean owning their lifetime in two places.
        return;
      }

      handles.disposed = true;
      // The mark has nothing left to protect once the pane is gone.
      endPaneMove(paneId);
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
    applyAppearance(handles.term, appearance, { themeId, fontFamily, fontSize });
    // A font change alters cell size, so the grid has to be remeasured.
    safeFit(handles, host);
    // `themeRegistry` is not read here: it is what `applyAppearance` resolves `themeId`
    // through, so an edit to a custom theme has to re-run this even though every other
    // value is unchanged.
  }, [paneId, appearance, themeId, fontFamily, fontSize, themeRegistry]);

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
    setMenu({
      x: event.clientX,
      y: event.clientY,
      selection,
      link,
      // Resolved at the moment of the click, because the menu is a snapshot of what was
      // under the pointer and the buffer keeps moving underneath it.
      span: expandAtPointer(paneId, event.clientX, event.clientY),
    });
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

      {/*
        Only for a pane that reaches off this machine. A local shell that exits has
        already said so on its own last line and is closed with ⌘W; a connection that
        drops is a different event, and the difference is that the thing at the other
        end is gone rather than finished.
      */}
      {remote && (exited || connecting) && (
        <ConnectionStrip
          connecting={connecting}
          exitCode={exitCode}
          command={[program, ...(paneArgs ?? [])].filter(Boolean).join(" ")}
          onReconnect={() => reconnectPane(paneId)}
        />
      )}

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

      {/*
        The offer to install the hook where this pane's prompt has gone. Drawn by the
        pane rather than by `App` because only the pane can carry out the answer: the
        script is typed into this terminal, through the id `pty_spawn` gave it. It
        renders nothing unless the question in the store is this pane's own.
      */}
      <RemoteIntegration paneId={paneId} onSubmit={(text) => writeToPane(paneId, text)} />
    </div>
  );
}

// -------------------------------------------------------------------- pieces

/**
 * What happened to a remote pane's session, and the one thing that can be done next.
 *
 * Two states, and both are facts rather than inferences. **Disconnected** is the exit
 * `pane://exited` reported, with the status it carried. **Connecting** is Tervin's own
 * spawn being in flight — a fact about what Tervin did, not about a connection, which
 * is the distinction the whole feature turns on: there is no reconnection to an SSH
 * session, and a state called "Reconnecting" would be claiming one.
 *
 * A probe result is deliberately not shown here. `Reachability` answers "does the port
 * answer", which is a different question from "is this pane attached to anything", and
 * putting it in this strip would let a green chip sit beside a dead session.
 */
function ConnectionStrip({
  connecting,
  exitCode,
  command,
  onReconnect,
}: {
  connecting: boolean;
  exitCode: number | null;
  command: string;
  onReconnect: () => void;
}) {
  return (
    <div
      className="row"
      // Along the bottom, over the output rather than pushing it: the terminal's row
      // count is what the shell was told, and taking a row away would reflow it.
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 6,
        gap: "var(--sp-4)",
        padding: "var(--sp-3) var(--sp-4)",
        background: "var(--tervin-bg)",
        borderTop: "1px solid var(--tervin-line)",
      }}
      role="status"
    >
      <span className={connecting ? "dot" : "dot dot-amber"} aria-hidden="true" />
      <div className="col grow" style={{ gap: 1, minWidth: 0 }}>
        <span style={{ fontSize: "var(--text-control)" }}>
          {connecting ? "Connecting" : "Disconnected"}
        </span>
        <span className="meta" style={{ textWrap: "pretty" }}>
          {connecting ? connectingDetail(command) : disconnectedDetail(command, exitCode)}
        </span>
      </div>
      {!connecting && (
        <button className="btn btn-sm" onClick={onReconnect}>
          Reconnect
        </button>
      )}
    </div>
  );
}

/**
 * What ended, and what Reconnect would actually do.
 *
 * The second sentence is the honest half and it is worded to be unmistakable: the
 * command runs again, which starts a *new* session. Nothing is restored, resumed or
 * recovered — those words are all wrong here and one of them would be believed.
 *
 * `ssh` gets a sentence of its own because it is the case where "a new shell" is
 * exactly true and worth saying; a serial device gets one that claims only what
 * reopening it does, since what answers on the other end is the device's business.
 */
function disconnectedDetail(command: string, exitCode: number | null): string {
  const ended =
    exitCode === null
      ? `${command} ended.`
      : `${command} exited with status ${exitCode}.`;
  return `${ended} Reconnect runs it again: ${newSessionClause(command)}`;
}

function connectingDetail(command: string): string {
  return `Running ${command} again: ${newSessionClause(command)}`;
}

/** What running the command a second time gets you — and what it does not. */
function newSessionClause(command: string): string {
  // Matched on the program rather than the whole line, so `/usr/bin/ssh` is the same
  // case as `ssh`. Anything else gets the sentence that claims only what reopening it
  // does: what answers on the far side of a serial device is the device's business.
  return /(^|\/)ssh$/.test(command.split(" ")[0] ?? "")
    ? "a new shell on the host, below the output above. The previous shell and anything " +
        "running in it have ended, and nothing above is restored."
    : "a new session, below the output above. The previous one has ended, and nothing " +
        "above is restored.";
}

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

  // Only when the pointer landed on a recognised kind. A "Select word" here would name
  // what a double-click already does, and a "Select line" what a triple-click does; the
  // rung worth a control is the one with no gesture of its own.
  if (state.span?.expansion.kind) {
    items.push({
      label: `Select ${KIND_NOUNS[state.span.expansion.kind]}`,
      run: () => selectSpan(paneId, state.span!),
    });
  }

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

function applyAppearance(
  term: Terminal,
  a: Appearance,
  pane: { themeId: string; fontFamily: string; fontSize: number },
): void {
  // The theme and the font travel separately from the record they usually come out of,
  // because they do not always come out of it: sync decides the theme from the pair and
  // the observed system, and a terminal profile can override either on one pane. Only
  // the caller inside React can see all of that, so it resolves and this applies.
  const theme = findTheme(pane.themeId);
  term.options.theme = toXtermTheme(theme);
  term.options.fontFamily = pane.fontFamily;
  term.options.fontSize = pane.fontSize;
  term.options.lineHeight = a.lineHeight;
  term.options.cursorStyle = a.cursorStyle;
  term.options.cursorBlink = a.cursorBlink;
  term.options.scrollback = a.scrollback;
  term.options.wordSeparator = a.wordSeparators;
  term.options.screenReaderMode = a.screenReaderMode;
}

export type { IViewportRange };
