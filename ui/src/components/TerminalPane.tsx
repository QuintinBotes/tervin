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
 * returning the fragment under the cursor. A shell that never sends 133;B has no
 * recorded position at all and answers null for the life of the pane — a pane opened
 * on `ssh`, or on a shell whose hook was declined, is where that happens. It used to
 * be claimed of bash as well, on the theory that the user's rc files set `PS1` after
 * the hook appended the marker to it; that was never the reason, and bash reports
 * 133;B like every other injected shell. Both remaining cases are limitations to
 * state, not to guess around.
 *
 * WHERE A BLOCK IS COMES FROM THE SAME MARKS, and the `block://` events say only what it
 * is. `133;C` opens a position on the row `133;B` recorded and `133;D` closes it, both read
 * in the parser handler for the reason the prompt column is read there. The event naming a
 * Block crosses a different transport and either side can be first, so whichever half
 * arrives first is held and whichever arrives second draws the Block. `Pairing` below is the
 * start channel's rendezvous, matched by ordinal because a mark carries no Block id, and
 * `EndChannel` is the finish channel's, routed through each Block's own ordinal because a
 * finish event carries an id and its *arrival order* carries nothing. Nothing is drawn from
 * the cursor when an event lands: for a command that finishes inside one PTY read the cursor
 * is 31 rows past the Block's own first row by the time the read has been applied, which is
 * another command's row rather than an imprecision.
 *
 * **Where no end row was observed, the card keeps the rows its own `133;C` and the frames
 * since gave it, and stops growing.** Three things produce that: a Block `on_session_end`
 * closed, which writes no `133;D` at all and whose event is then held for the life of the
 * pane; a `133;D` written with the shell at the buffer's very first row, which has no row
 * above it to register on; and a `133;D` on a buffer no card is drawn from. None of them is
 * measured to the cursor, and the interface says nothing extra about any of them.
 * `docs/ARCHITECTURE.md`'s terminal-well section argues it where a reader will look.
 */

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { isOnAltScreen, publishAltScreen, subscribeAltScreen } from "../lib/altscreen";
import { nextMarkLine } from "../lib/blocknav";
import { copyText, holdsCopy, useMasked } from "../lib/cover";
import { paneIsMuted } from "../lib/noticemutes";
import { registerFileDropTarget, shellLineForPaths, shellQuote } from "../lib/filedrop";
import { roleLabel } from "../lib/rolelevel";
import { programStatusLabel, STRINGS, t, type StringKey } from "../lib/strings";
import { DEFAULT_BINDINGS, formatChord } from "../lib/keymap";
import { stickyCommandFor } from "../lib/sticky";
import { ignoredSuggestions, loadIgnoredSuggestions, setSuggestionIgnored } from "../lib/ignoredsuggestions";
import { QUOTED, shellSuggestion, typeable } from "../lib/shellsuggest";
import { inlineSuggestion, isAcceptKey, nextWord } from "../lib/suggest";
import { describeBehind, linesBehind } from "../lib/viewport";
import {
  apply as applyScrollback,
  describeScrollback,
  enterAt,
  placeAt,
  reanchor,
  selectionSpan,
  withQuery,
  type BufferView,
  type ScrollbackCursor,
  type ScrollbackState,
} from "../lib/scrollback";
import {
  Terminal,
  type IDecoration,
  type IEvent,
  type ILink,
  type IMarker,
  type IViewportRange,
} from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
// Type only, on purpose: the search addon's code arrives through a dynamic `import()`
// the first time a search is opened, so a pane that is never searched never pays for
// it. The image addon is the same one step further — even its type appears only in the
// gate below, which loads it on the first image-bearing sequence. Making either import
// a value again would silently put both back into every pane's mount.
import type { SearchAddon } from "@xterm/addon-search";
import { SerializeAddon } from "@xterm/addon-serialize";

import * as api from "../lib/api";
import {
  BROADCAST_SECURE_INPUT_NOTICE,
  anyReadout,
  broadcastTabOf,
  describeBroadcast,
  describeError,
  errorCode,
  keyContextFor,
  noteClipboardText,
  approvalsForThread,
  overlayOpen,
  paneAppearance,
  paneHoldsApproval,
  runningInPanes,
  tabDisplayTitle,
  useKeymap,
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
import { hintTargets, resolveHint, type HintTarget } from "../lib/hints";
import { openFileInSplit } from "../lib/filepane";
import { endPaneMove, keyboardIsHeld, paneIsMoving } from "../lib/panemove";
import {
  arrivingPane,
  moveToWindow,
  paneHeld,
  whenHere,
  windowUnderPointer,
  type ArrivingPane,
  type Leaving,
  type MoveWhat,
} from "../lib/windowmove";
import { drawHeld, type Grid } from "../terminal/heldgrid";
import { packPane, unpackPane } from "../terminal/paneparcel";
import { useOtherWindows, windowName } from "./otherwindows";
import { hostLost, ownMachineUrl } from "../lib/hostpane";
import { lineFromPaneExit, lineFromPairingReset, lineFromSupervisorLost } from "../lib/logfeed";
// The same walk the keyboard uses to step between panes, so the number the well's
// header draws is the position ⌘] counts to rather than a second ordering of its own.
import { listPanes, paneNameId } from "../lib/panes";
import { stripTabs } from "../lib/spaces";
// A type, and it has to stay a type: `steprunner` reads the store, and the store's own
// import of it is type-only for the same reason. Nothing about a pane is imported *from*
// there — this is the shape the two agree on, and the three functions below fill it.
import type { PaneAccess } from "../lib/steprunner";
import {
  chooseRenderer,
  clearRendererAttempt,
  markRendererAttempt,
  type RendererMode,
} from "../lib/renderer";
import { frameDrawn } from "../lib/framesample";
import { SEARCH_MATCH, findPalette, toXtermTheme } from "../design/themes";
import { rejoin } from "../lib/rejoin";
import { drawPicture, terminalGround, useTerminalPicture } from "../lib/terminalimage";
import { usePaneGround } from "../lib/paneground";
import { cardLook, terminalLook, terminalSpace } from "../lib/terminallook";
import { measureOnceLoaded } from "../lib/terminalfont";
// The glass well. Everything about a Block card lives behind these modules, which is what
// let the second prototype be deleted as a directory on 2026-09-13 rather than unpicked
// from this file.
import {
  cardsOn,
  cardsVersion,
  closeCard,
  disposeCardsOn,
  openCard,
  retintCards,
  sealCard,
  subscribeCards,
} from "../terminal/blockcards";
import type { BlockRole, CardView } from "../terminal/blockcards";
// The sentinel that separates a scrollback trim from the other ways a marker dies. Armed
// here as well as in `blockcards.ts`, because it is only evidence about the trims that
// happen after it is registered and a Block's own marker must never be the older of the two.
import { watchFrontTrims } from "../terminal/fronttrim";
import { disposePathsOn, refreshPaths } from "../terminal/pathdecorations";
import { BlockHeader } from "../terminal/BlockHeader";
import {
  agentBlocks,
  attachHistory,
  clearGrid,
  historyCards,
  setCurrentFind,
  subscribeHistory,
  type PaneHistory,
} from "../terminal/history";
import {
  cardLines,
  cardMatches,
  commandsMatched,
  firstStop,
  forgetTexts,
  loadTexts,
  nextStop,
  patternOf,
  reveal,
  searchedInPart,
  type CardMatch,
  type FindStop,
} from "../terminal/historyfind";
import { endPattern, findByPattern, patternMatches, patternOn, stepOnGrid } from "../terminal/patternfind";
import { runningAgentCommands } from "../terminal/nesting";
import { attachScreen, screenIsShared, takeScreenBack } from "../terminal/sharedscreen";
import { PaneDrawing } from "../terminal/drawing";
import { HeldTab } from "../terminal/heldtab";
import { CommandField as FieldKeeper } from "../terminal/commandfield";
import { CommandField } from "../design/tervin/CommandField";
import { PromptColours, type PromptContext } from "../terminal/promptcolours";
import { aliasOffer, aliasesIn, EXPAND_KEY, NO_ALIASES, type Aliases } from "../terminal/aliasoffer";
import { TypedMenu, type PromptLine } from "../terminal/typedmenu";
import { GridCover } from "../terminal/gridcover";
import { GuessLayer } from "../terminal/guesslayer";
import { cardsAsAnsi } from "../terminal/historyansi";
import { HistoryColumn, followBottom, selectedText } from "../terminal/HistoryColumn";
import { keepMouse, mouseKept } from "../terminal/mousereport";
import { cellWidth, rectangleFrom, rejoinSelection, startsRectangle } from "../terminal/selection";
import { PaneHeader } from "../design/tervin/PaneHeader";
import { OncePagesAway } from "./PagePane";
import { PaneContributed } from "./Contributed";
import { FarShellPanel } from "../terminal/FarShellPanel";
import { PicturePanel, placePicture, type HeldPicture } from "../terminal/PicturePanel";
import { handOver } from "../lib/attach";
import { clipboardImage } from "../lib/images";
import { useRunsIn } from "../terminal/runsin";
import { farShellReason, heardOfShell, isFarBlock, shellIsOnHost, useFarShell } from "../terminal/farshell";
import { Button } from "./ui/button";
import { PaneApproval } from "../design/tervin/ApprovalCard";
import {
  agentGlyph,
  agentNote,
  gitRailTitle,
  isolationOf,
  modeOf,
  railDirectory,
  usePaneRepo,
} from "../surfaces/terminal/panefacts";
import { PaneChromeContext } from "./panechrome";
import { usePaneHead } from "./panehead";
import { formatClock } from "../lib/time";
import { optionIsMeta, trackOption, type OptionHeld } from "../lib/optionmeta";
import { setGridLigatures } from "../lib/ligatures";
import { attachGraphemes, type GraphemeMode } from "../lib/graphemes";
import { attachKittyKeyboard, encodeKey } from "../lib/kittykeyboard";
import { heldCommandLine, reachesHost, resumeCommand, type AgentSession, type HeldCommand } from "../lib/session";

interface Props {
  paneId: string;
  active: boolean;
  /** Whether the pane is on screen, which an unfocused half of a split is. */
  shown?: boolean;
  onFocus: () => void;
  /** Told whether this pane has a question on screen, for the quick terminal's window (#990). */
  onAsking?: (asking: boolean) => void;
}

/**
 * The empty card list, as one array rather than a fresh one per render.
 *
 * A pane with no terminal yet produces this on every render, and a new `[]` each time would
 * make the portal list a new value for React to reconcile for a pane that is drawing no
 * cards at all.
 */
const EMPTY_CARDS: ReturnType<typeof cardsOn> = [];

/**
 * How far one side of a rendezvous may run ahead of the other before this pane lets go of
 * what it is holding for it.
 *
 * Both sides cost memory and neither is bounded by anything else. A mark waiting for its
 * event holds a marker; an event waiting for its mark holds a `BlockSummary`. The lead is
 * real in both directions and was measured in both: a thirty-line command applied in one
 * PTY read leaves the bytes 31 rows ahead, and `docs/PERFORMANCE.md`'s row 2 has the events
 * seconds and thousands of rows ahead instead. 1,024 is far beyond either, and beyond the
 * bursts observed in the running app: ten command lines in the harness, with unbracketed
 * pasted scripts expected to be tens of lines. Every live `133;C` produces a
 * `BlockEvent::Started`, so a lead past this is a pairing defect rather than transport
 * latency.
 *
 * At the crossing the side that is ahead lets go of everything it holds, and says so once.
 * What that costs is a card for each of those Blocks and nothing else: the ordinals below
 * go on counting, so every command after the reset still meets its own half. The number is
 * a recovery policy rather than proof of a lost event, since a large enough real paste or
 * delay can reach it too.
 */
const MAX_UNPAIRED_BLOCK_STARTS = 1024;

/**
 * A row one of the shell's own marks was written on, with the fact that decides what a dead
 * marker means.
 *
 * The marker alone cannot answer it. `Marker.dispose` sets the line to `-1` before it fires,
 * so by the time anything asks, a marker trimmed out of the scrollback and a marker cleared
 * off the alternate screen look identical, and
 * `cannot_tell_a_trimmed_start_from_an_alternate_screen_start_by_the_marker_alone` in
 * `ui/src/terminal/pairingbytes.dom.test.ts` is that refusal driven through a real xterm.
 * Reading the *active* buffer instead answers only for the moment of asking.
 *
 * So the buffer is recorded where it is observed, which is the instant the marker is
 * registered. Deciding it later from where the marker came from ("a marked row is on the
 * normal buffer, because that is where a shell sits at its prompt") is an argument rather
 * than an observation, and a program that exits without `\x1b[?1049l` is the case it gets
 * wrong: the shell then draws its prompt, its `133;C` and its `133;D` on the *alternate*
 * buffer, and a row there is not a row any card on the normal buffer may be measured to.
 * Form A's re-anchor runs a frame after the disposal, by which time the active buffer is
 * normal and this field is the only guard left, so a card would be moved over rows
 * belonging to other commands.
 */
interface MarkedRow {
  marker: IMarker;
  /** The marker was registered while the normal buffer was on, rather than the alternate. */
  onNormalBuffer: boolean;
}

/**
 * The command-start channel: `133;C` marks meeting `block://started` events, by ordinal.
 *
 * The bytes decide *where* a Block is and the events decide *what* it is, and neither
 * channel can be waited for: a command that finishes inside one PTY read has its whole
 * exchange applied before its `block://started` crosses, and a window whose writes are
 * seconds behind its events has the opposite. So both sides are held and whichever half
 * arrives second draws the Block.
 *
 * **The ordinal is what they meet at, and matching positionally is forced rather than
 * chosen.** A `133;C` carries no Block id, so there is nothing else to match it on.
 * `handle_block_events` in `crates/tervin-app/src/commands.rs` emits `BlockEvent::Started`
 * inline, in the order `block-engine` produced it, so start event n really is the answer to
 * mark n. That is a fact about one arm of one function and is written here because the
 * pairing rests on it: **the finish arm of the same function does not hold it**, which is
 * why `EndChannel` below is routed by Block id instead of counted.
 *
 * A queue says the same thing as an ordinal right up until something has to be dropped, and
 * then it says it one Block out for the rest of the pane's life. `marked` and `evented` are
 * therefore the whole of the accounting, and a mark with no row to offer needs no
 * placeholder to hold its slot: the counter has already counted it. A `133;C` the shell drew
 * no `133;B` before, and a row the scrollback trimmed before its event arrived, both leave
 * nothing in `rows` and are still counted, which is why an event whose ordinal is below
 * `marked` and finds no row is answered with "no row was observed" rather than held.
 *
 * At most one of the two maps holds anything at a time, which is the arithmetic rather than
 * a rule: `rows` only ever holds ordinals at or above `evented`, `events` only ever holds
 * ordinals at or above `marked`, and one of those two ranges is always empty.
 *
 * **What is not guaranteed**: that the two counts end level. A start mark with no event
 * behind it is not one of the ways they part, because `builder.rs` pushes a
 * `BlockEvent::Started` on every `133;C` it reads, including the last one before a shell
 * exits under its command. What does part them is a start *event* whose mark has not been
 * parsed, which the maps above hold until it is, and a half released at the bound, which is
 * counted and drawn as nothing.
 *
 * The end channel's own unmatched half is a finish rather than a mark, and `on_session_end`
 * is where it comes from: the builder closes that Block with no `133;D` behind it, so its
 * finish event waits in `EndChannel` for a mark that will never be read. A supervisor's
 * replay is on neither list: `forgetBlockStarts` clears both channels and resumes every
 * counter at one ordinal rather than holding anything.
 */
interface Pairing {
  /** How many marks this pane has read on this channel, and the ordinal the next one takes. */
  marked: number;
  /** How many events it has been handed, and the ordinal the next one takes. */
  evented: number;
  /** Rows whose event has not arrived, by ordinal. Absent is "no row was observed". */
  rows: Map<number, MarkedRow>;
  /** Events whose mark has not been parsed, by ordinal. */
  events: Map<number, api.BlockSummary>;
}

/**
 * The command-end channel: end marks meeting `block://finished` events, routed by Block id.
 *
 * **Counting arrivals here would be wrong, and it was.** `handle_block_events` spawns a
 * detached thread per finished Block, writes it to SQLite there, and emits
 * `block://finished` from inside that thread, so two Blocks whose writes take different
 * times arrive in either order. Nothing about the arrival order of this channel is a fact
 * about which command ended, and an ordinal taken from it hands command 1 the rows of
 * command 2 while both counters stay level, so nothing detects it either.
 *
 * A finish event does carry a Block id, which is what makes the other route available. The
 * *marks* are still in stream order and still one end per start, which `markedCommandOpen`
 * mirrors from `builder.rs`, so the nth end mark belongs to the nth command. The start
 * channel already learned which ordinal a Block is, so a finish is routed through its
 * Block's start ordinal rather than through its own arrival: `ordinalOf` is that hop, and
 * the two absences below are the two ways it can be waited on.
 *
 * The rule this leaves is one sentence: a Block's end row is the row of the end mark with
 * its own command's ordinal, or nothing.
 */
interface EndChannel {
  /** How many end marks this pane has read, and the ordinal the next one takes. */
  marked: number;
  /**
   * Which command ordinal each Block is, learned when its start event met its mark.
   *
   * The entry goes when the Block's finish is drawn. One that never finishes leaves it, so
   * it carries the same 500 the per-Block collections around it do and for the same reason:
   * a session that never scrolls trims nothing that would remove it.
   */
  ordinalOf: Map<string, number>;
  /** End rows whose Block has not been routed here yet, by command ordinal. */
  rows: Map<number, MarkedRow>;
  /** Finish events whose command ordinal is known and whose end mark is not parsed yet. */
  awaitingRow: Map<number, api.BlockSummary>;
  /**
   * Finish events whose Block has no ordinal yet, by Block id.
   *
   * Its `block://started` has not met its own `133;C`, so nothing here knows which command
   * this is. Emitted inline and ahead of this event, so it is a wait rather than a loss,
   * except where the start channel let that half go at its bound.
   */
  awaitingStart: Map<string, api.BlockSummary>;
}

/**
 * A mark was read here: the event that was waiting for it, or null while none is.
 *
 * The row is handed back to the caller rather than stored when an event is waiting, because
 * the caller is the one that draws. A null row is counted exactly as a row is, for the
 * reason `Pairing` gives: what holds the pairing is the ordinal.
 */
function markArrived(pairing: Pairing, row: MarkedRow | null): api.BlockSummary | null {
  const ordinal = pairing.marked;
  pairing.marked += 1;
  const waiting = pairing.events.get(ordinal);
  if (waiting) {
    pairing.events.delete(ordinal);
    return waiting;
  }
  // Below the event channel's own count with nothing held here is an event the bound let go
  // of, so this row is owed to nobody. Kept, it would be memory nothing will ever read.
  if (ordinal < pairing.evented) {
    row?.marker.dispose();
    return null;
  }
  if (row) pairing.rows.set(ordinal, row);
  return null;
}

/**
 * An event arrived here: the row marked for it, or `met: false` while its mark has not been
 * parsed.
 *
 * `met` with a null row is the answer that draws no card, and it is a different answer from
 * `met: false`: the first is "this pane read the mark and observed no row", which nothing
 * later will improve on, and the second is "the bytes are still coming".
 */
function eventArrived(
  pairing: Pairing,
  block: api.BlockSummary,
): { met: true; ordinal: number; row: MarkedRow | null } | { met: false } {
  const ordinal = pairing.evented;
  pairing.evented += 1;
  if (ordinal < pairing.marked) {
    const row = pairing.rows.get(ordinal) ?? null;
    pairing.rows.delete(ordinal);
    return { met: true, ordinal, row };
  }
  pairing.events.set(ordinal, block);
  return { met: false };
}

/**
 * Let go of everything one side is holding once it is past the bound, and say how many.
 *
 * Zero while the pane is inside the bound, which is the ordinary answer and the one that
 * writes no line. The ordinals are untouched on purpose: they are the pairing, and releasing
 * them as well is what let a delayed counterpart of a discarded mark meet the event of a
 * command that ran after the reset.
 */
function releaseUnpaired(pairing: Pairing): number {
  const held = pairing.rows.size + pairing.events.size;
  if (held <= MAX_UNPAIRED_BLOCK_STARTS) return 0;
  for (const row of pairing.rows.values()) row.marker.dispose();
  pairing.rows.clear();
  pairing.events.clear();
  return held;
}

/**
 * The same, for the end channel's three halves, and `ordinalOf` is not one of them.
 *
 * That map is per Block rather than per unmatched half: a running command has an entry and
 * is owed nothing, so clearing it here would strand every Block currently on screen. It
 * carries its own 500, stated where it is declared.
 */
function releaseUnpairedEnds(ends: EndChannel): number {
  const held = ends.rows.size + ends.awaitingRow.size + ends.awaitingStart.size;
  if (held <= MAX_UNPAIRED_BLOCK_STARTS) return 0;
  for (const row of ends.rows.values()) row.marker.dispose();
  ends.rows.clear();
  ends.awaitingRow.clear();
  ends.awaitingStart.clear();
  return held;
}

/** Per-pane handles, held outside React so effects can reach them cheaply. */
interface Handles {
  term: Terminal;
  fit: FitAddon;
  /** The grid tmux holds this pane at, the text size it would have, and what it has room for. */
  held: { grid: Grid; fontSize: number; room: Grid | null } | null;
  /** tmux let go of the size, and has not been told since what this pane has room for. */
  letGo?: boolean;
  /**
   * This pane's finished commands, released out of the grid into cards at each prompt mark
   * (spec 049). Fed from the OSC 133 handler and the pairing below; `HistoryColumn` draws it.
   */
  history: PaneHistory;
  /** When a command can be written in a box at the pane's foot, and how much of the foot it covers (#1032). */
  field: FieldKeeper;
  foot: number;
  footTimer?: ReturnType<typeof setTimeout>;
  /**
   * Null until the first search touches this pane. The addon is attached by
   * `searchAddonFor`, from a module that is only fetched once a search opens —
   * see the lazy-addons section below.
   */
  search: SearchAddon | null;
  /** Turns the live buffer back into terminal output, for session restore. */
  serialize: SerializeAddon;
  /** The keyboard flags a program pushed, which the serialiser does not know of. */
  kitty: ReturnType<typeof attachKittyKeyboard>["flags"];
  /** Whether it is measuring by grapheme cluster, which the serialiser does not know either. */
  graphemes: GraphemeMode;
  /** Its screen is on the way from another window, laid out for the size it had there. */
  arriving: boolean;
  /** Until the host says it is this window's, taking it down here must not end it (#980). */
  provisional: boolean;
  /**
   * The pane's write path for PTY bytes, and the image addon's keeper: it watches for
   * the first sixel or iTerm2 image introducer and only then loads the addon.
   */
  images: ImageAddonGate;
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
  prompt: { marker: IMarker; col: number; /** A Return has been sent to it. */ entered?: boolean; /** A key has, which its row may not show yet. */ typed?: boolean; /** A set-up shell's, so no line is read at it (#994). */ far?: boolean } | null;
  /**
   * The prompt a `133;C` has already opened a Block on, or null.
   *
   * The entry itself rather than a copy of its line, so the comparison is identity: `B`
   * replaces `handles.prompt` wholesale for every prompt the shell draws, and a row number
   * would match the next prompt drawn on a reused row of a cleared screen.
   *
   * One Block per prompt is what it holds, and the shell is what makes that true: it draws
   * one prompt per command, so two execute marks with no `133;B` between them are two
   * commands and only the first of them has a prompt row of its own. Without this the second
   * would take a second marker on the first one's row and a second card would claim it.
   * `attachMarkOnlyPairing` in `ui/src/terminal/pairingbytes.dom.test.ts` spends the prompt
   * the same way, one line after it opens a position on it.
   */
  blockOpenedOnPrompt: { marker: IMarker; col: number } | null;
  /**
   * Where each command start this pane has read was, waiting for the event that names it.
   *
   * A Block begins on the row its shell drew the prompt on, and that row is only knowable
   * from where the shell's own `133;C` sits in the byte stream. The event naming the Block
   * crosses a different transport and arrives whenever it arrives: for a command that
   * finishes inside one PTY read, which is most of them, that is after the output *and* the
   * next prompt have been written. Measured, and it is what this exists for: a card's
   * `startLine` read 2 in a five-line buffer whose command was on line 0, with the header
   * drawn under the output rather than over the command, and
   * `reaches_the_end_of_a_one_read_exchange_before_the_cursor_is_still_on_the_block` in
   * `ui/src/terminal/pairingbytes.dom.test.ts` puts the same lead at 31 rows.
   *
   * **Nothing here is ever read off the cursor.** The row is the one the mark sits on or it
   * is nothing at all, in both directions and on both channels. A cursor read at event time
   * is another command's row far more often than it is this Block's, and a card there is not
   * a Block drawn imprecisely: it is a header and a fill over somebody else's output. That
   * is what `docs/PERFORMANCE.md`'s row 2 attributed 67,466 row tints to, with all five
   * hundred cards opening on line 0 of a buffer nothing had been written into.
   *
   * See `Pairing` for how the two halves meet and why the meeting point is an ordinal.
   */
  startPairing: Pairing;
  /**
   * Where each command end this pane has read was, and which Block each one belongs to.
   *
   * A Block ends on the row the shell wrote `133;D` on, and the event reporting it is
   * emitted from the backend's own persistence thread, so it can arrive after the next
   * command has written *and* out of order against its neighbours: a card that took its last
   * row from the cursor drew an accent bar over the next command's output, and one that took
   * it by counting arrivals took the next command's mark outright. See `EndChannel`.
   *
   * What counts as an end here mirrors `builder.rs` rather than guessing at it, because two
   * readers that disagreed about what an end is would put this channel's ordinals out by one
   * for good: `133;D` is one, a `133;A` with a command open is one because the builder closes
   * that command as Unknown, and a `133;C` with a command open is one because the builder
   * closes the previous command before it starts the next.
   */
  ends: EndChannel;
  /**
   * A backlog has been reported here and the pairing has not been observably in step since.
   *
   * One line per failure rather than one per command. A pane whose two channels sit exactly
   * at the bound crosses it again on every command that arrives, and the reader would be told
   * the same thing forever. Cleared the moment both channels have counted the same number of
   * commands, which is the pairing observably back in step rather than a guess that it might
   * be.
   */
  pairingReported: boolean;
  /**
   * A command start has been marked here and nothing has marked its end yet.
   *
   * The pane's own copy of the one bit of `builder.rs`'s phase machine that decides whether
   * a mark is an end: the builder finishes an open command on `133;D`, on a `133;A` that
   * arrives with one open, and on a `133;C` that starts the next one. Reading only `133;D`
   * would leave those two ends uncounted, and one uncounted end puts `endPairing` out by one
   * for the rest of the pane's life.
   */
  markedCommandOpen: boolean;
  /**
   * The rest of a command from this project's history, or from the shell's completions, drawn
   * dim after the cursor, or null (#567, #972). On the handles rather than in the effect, because the key handler that types it
   * is attached once with the terminal and outlives the effect when the pane moves tabs.
   */
  suggestion: { line: string; rest: string } | null;
  /** The typed command's colours and the underline of a missing program (#971). */
  colours: PromptColours;
  /** A Tab waiting for the shell's answer, and the completions under the typed line (#993). */
  tab: HeldTab;
  typedMenu: TypedMenu;
  /** What is drawn over a key or a password, where that is asked for (#981). */
  cover: GridCover;
  /** Typed letters another machine has not answered yet (#1009). */
  guesses: GuessLayer;
  /**
   * The terminal in this pane a selection was most recently made in, or null.
   *
   * Null and the live terminal mean the same thing and are kept apart only because null is
   * "nothing has been selected here yet". It could name a second terminal in the pane while
   * the deleted prototype put one card terminal per finished Block above the live shell, and
   * `selectionSource` is what checks the recorded one is still one of the pane's.
   */
  selectionFrom: Terminal | null;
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
   * Why Blocks are forming here and cannot be drawn where they happened.
   *
   * Held beside `noBlocksReason` rather than inside it, for the reason the store's
   * copy gives: a prompt that stopped sending its end mark still produces Blocks, and
   * the keystroke paths that read `noBlocksReason` — `paneObservability`, the
   * tab-close question — would answer with a loss the pane did not have.
   *
   * What it does reach is ⌘↑ and ⌘↓, which have nothing to jump to either way: a Block
   * with no prompt mark behind it gets no row and so no marker, and this is the only
   * sentence that says why.
   */
  unplacedBlocksReason: string | null;
  /**
   * What this pane is drawn with, and when it lets go of it. See `terminal/drawing.ts`.
   *
   * Settings reports `drawing.renderer` rather than the choice, because "WebGL is
   * selected" and "WebGL is drawing" are different claims and only the second is worth
   * showing.
   *
   * "Attached" is as far as this goes: the addon took the terminal without throwing. It
   * is not a claim that a frame was painted — that is what the attempt marker is for,
   * and it is deliberately a separate mechanism because a driver can take the process
   * down with no exception for anything here to catch.
   */
  drawing: PaneDrawing;
  backendPaneId: string | null;
  /**
   * Why this window can no longer reach the supervisor holding this pane's session.
   *
   * Beside `backendPaneId` rather than replacing it, because the id is what the offer to
   * look for that session again is made with — clearing it would throw away the only
   * name the supervisor knows the pane by. What this does instead is stop the write
   * paths: a keystroke sent down a connection that has ended is a rejected promise per
   * character, and a pane that swallowed them would be taking input for a shell it
   * cannot reach.
   *
   * On the handle rather than read from the store at each keystroke, for the reason
   * `backendPaneId` is here: the input path runs per character and must not take a
   * detour through React.
   */
  supervisorLost: string | null;
  /** The attach this pane is waiting on, until its replay has been read; null otherwise. */
  takingBack: TakingBack | null;
  /**
   * What the user typed before this pane had a session to send it to, oldest first; null once
   * one has answered or failed to start. Only typing: what xterm answers on a program's behalf
   * at this point is about restored text, which nothing is waiting on.
   */
  earlyInput: Uint8Array[] | null;
  /**
   * OSC 133 payloads the host says this pane's shell signed and the parser has not reached
   * yet, each with how many times (#161). A mark that is not in here is output.
   */
  signedMarks: Map<string, number>;
  /** The aliases this pane's shell last said it has (#1008). None until it has. */
  aliases: Aliases;
  /** The prompt an alias's key was last sent at, so that the shell's refusal can be said. */
  expandedAt?: Handles["prompt"];
  /**
   * Ask a supervisor for this pane's session again.
   *
   * Held here for the reason `respawn` is: the button that calls it is outside the mount
   * effect, and a pane that moved between tabs must reattach into the terminal it is
   * drawn in now.
   */
  reattach: (() => void) | null;
  /**
   * Start a session in this pane, for a pane whose own has ended.
   *
   * Held here rather than closed over by the mount effect for the reason `term` is:
   * `reconnectPane` is called from a button that is not inside that effect, and on
   * the far side of a detach the effect runs again — so this is reassigned on every
   * mount and always points at the terminal the pane is actually using.
   */
  respawn: (() => void) | null;
  /** The toast offering this pane's stored command, which stays until answered or the pane goes. */
  offer: string | null;
  /**
   * This pane's history has been written and its shell asked for.
   *
   * Both happen once per shell, not once per mount — see `startPane`, which is the only
   * thing that sets it.
   */
  started: boolean;
  disposed: boolean;
  /**
   * The vi-mode cursor over this pane's scrollback, or null when the mode is off.
   *
   * Out here with `marks` and `prompt` for the same reason those are: the keystrokes
   * that drive it arrive at `App`'s window listener, outside React entirely, and a pane
   * that reached its own mode through the component tree could not answer them.
   */
  scrollback: ScrollbackMode | null;
  /** The labels hint mode drew over this pane, or null when it is off (#565). */
  hints: HintMode | null;
  /**
   * Told whenever the mode's state changes, so the pane can draw its strip.
   *
   * One callback rather than a store field. The mode is one pane's, it ends when that
   * pane stops holding the keyboard, and the mark it needs is inside the pane — so
   * nothing outside this component has a question about it to answer.
   */
  onScrollback: ((view: ScrollbackView | null) => void) | null;
  /**
   * Whether the data xterm is emitting right now is something the user did here.
   *
   * `onData` is not a keystroke channel, and treating it as one is what let a program in
   * one pane type into every other. xterm fires it for the answers the *terminal* writes
   * back on a program's behalf — cursor position (DSR/CPR), device attributes, DECRQM,
   * the focus reports — and those are replies to output with no keystroke anywhere near
   * them: `printf '\e[6n'` in one member put `^[[24;1R` at the prompt of every other.
   *
   * Set from `CoreService.onUserInput`, which fires immediately before `onData` for
   * exactly the sites that pass `wasUserInput` — keys, IME composition, paste, mouse
   * reports — and not at all for a reply. It is not on the public `Terminal`, so
   * `userInputHook` reaches through `_core`; the alternative was a hand-kept list of
   * reply sequences, and that list goes stale silently the next time xterm learns a new
   * one. If a future xterm moves the event, this stays false and the broadcast delivers
   * nothing rather than delivering replies — `terminal-broadcast.dom.test.tsx` fails on
   * its first assertion, which is where that should be discovered.
   *
   * Consumed by the `onData` handler: one `triggerDataEvent`, one answer.
   */
  userInput: boolean;
  /**
   * True while a mouse gesture in this pane is being dispatched.
   *
   * `onUserInput` counts a mouse report as input, and for xterm's purposes it is one. For
   * a broadcast it is not: a report names a cell in *this* pane's grid, and the member
   * next to it has a different program at a different scroll position, so the click lands
   * somewhere nobody pointed at. Same for xterm's alt-click-moves-cursor, which sends
   * arrow keys counted out against this pane's prompt. Both are emitted synchronously
   * inside the DOM mouse event, which is what makes a flag cleared on the way out of it
   * exact rather than approximate.
   */
  pointerGesture: boolean;
  /**
   * Ask this pane to put the paste confirmation up, or null when none is mounted.
   *
   * A callback for the reason `onScrollback` is one: the dialog is one pane's, and the
   * caller that needs it — the paste-history picker — is an overlay that knows a pane id
   * and nothing else about the pane.
   */
  requestPasteConfirm: ((paste: PasteConfirm) => void) | null;
}

/** The live half of vi-mode scrollback: the state, and what xterm is drawing for it. */
interface ScrollbackMode {
  state: ScrollbackState;
  /**
   * Markers on the cursor's row and the selection anchor's.
   *
   * Rows are absolute, and a session under load trims the oldest ones away — which
   * renumbers every row below them. A marker follows its line through that and through
   * reflow, and disposes itself when the line leaves scrollback, so reading the row back
   * off a marker is the whole of the bookkeeping this would otherwise get wrong.
   */
  cursor: IMarker | null;
  anchor: IMarker | null;
  /** The cell drawn under the cursor, re-registered on every move. */
  decoration: IDecoration | null;
  /** True while the pattern field is open and holding the keyboard. */
  searching: boolean;
  /** The last pattern that matched nothing, or null. */
  missed: string | null;
}

/** What the pane's strip draws, recomputed on every change to the mode. */
interface ScrollbackView {
  /** Where the cursor is and what it is selecting, in words. */
  label: string;
  searching: boolean;
  missed: string | null;
}

const handlesByPane = new Map<string, Handles>();

/**
 * Panes with output no checkpoint has saved, by the store's pane id, each with the number of
 * the last of it (spec 055, US2).
 *
 * A map beside the handles rather than a field in the store: it changes on every chunk of
 * output, which is exactly the state CLAUDE.md keeps out of React. A pane leaves it only
 * when a save of everything up to its number has worked ({@link checkpointSerialiser}), or
 * when the pane goes.
 */
const unsavedOutput = new Map<string, number>();
let outputCount = 0;

/**
 * Each pane's card column, by pane id rather than on the handles: the column mounts with the
 * component and `anchorToBottom` runs from the terminal's own callbacks, which outlive a move
 * between tabs while the component on either side does not.
 */
const columnsByPane = new Map<string, HTMLDivElement>();

/**
 * How long the pane border stays marked after a bell, in milliseconds.
 *
 * 180ms is roughly eleven frames at 60Hz: long enough to register in peripheral
 * vision while looking at another pane, and short enough that a shell ringing once
 * per ambiguous completion — which is what a bell mostly is in practice — does not
 * leave the border permanently lit.
 *
 * `tervin/terminal.css` fades the mark over the same span. That duration is written there as a
 * literal and checked against this one by `design/motion.test.ts`, because an
 * animation outlasting the attribute would snap the border back mid-fade.
 */
const BELL_PULSE_MS = 180;

/**
 * How long the rows stay up after the text field has gone. A short command takes the field away and
 * brings it back, and its output is not to jump twice; longer than this would be a gap to look at.
 */
const FOOT_KEPT_MS = 150;

/**
 * How long the audible bell sounds, in seconds.
 *
 * A bell is a notification, not a sound effect. 90ms is past the ~50ms where a tone
 * stops reading as a click and well short of anything that could be described as a
 * chime.
 */
const BELL_TONE_SECONDS = 0.09;

/**
 * How long a command stored with a launch configuration waits for a prompt before it is
 * offered anyway.
 *
 * A login shell that sources a large `.zshrc` regularly takes a second or two to draw its
 * first prompt, so five seconds is well past a slow shell, and a pane that has reported no
 * prompt by then (an `ssh`, a declined hook, a program started in place of a shell) gets
 * the offer without one. Nothing is typed on this deadline or on the prompt mark: see
 * `offerStoredCommand`.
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
 * Build a terminal's DOM outside the document, then move it in.
 *
 * `term.open(parent)` appends its root to `parent` as its second statement and then
 * keeps working against a tree that is now live. Two of those statements are
 * `Viewport`'s constructor reading `offsetWidth` off the viewport and the scroll area
 * (`Viewport.ts:70`) — an insert followed by a read, which is a forced synchronous
 * layout. A forced layout costs in proportion to the whole document, and the document
 * grows by one terminal for every pane already mounted, so N panes cost O(N squared)
 * rather than N. Measured on the real app: `open` took 27ms a pane up to five panes,
 * 33.8 at eight and 51.8 at twelve.
 *
 * Opening into a node that is in no document leaves nothing to lay out, so the read is
 * free and the cost stops depending on how many panes came before. Measured the same
 * way: 21.0ms attached against 5.0 detached for the first pane, 12.0 against 1.0 for
 * the second.
 *
 * Moving the element afterwards is not a new trick — the pane-move path a few lines
 * below has reparented a live `term.element` since tabs learned to hand panes over,
 * for the reason written there: nothing xterm owns lives outside the element it built.
 * This does the same thing one step earlier.
 *
 * It used to cost `scrollBarWidth`, which is why `restoreScrollBarWidth` stood below this
 * and handed the measurement back. xterm.js 6.0.0 removed the field: `FitAddon` reserves
 * `overviewRuler.width || 14` now instead of asking a `Viewport` that no longer exists,
 * so a terminal opened detached and one opened attached reserve the same gutter and there
 * is nothing left to restore.
 */
function openDetached(term: Terminal, host: HTMLElement): void {
  // Not `document.createDocumentFragment()`: xterm reads `parent.ownerDocument`, and a
  // fragment's is the document but a fragment is not an element it can append to.
  const scratch = document.createElement("div");
  term.open(scratch);
  if (term.element) host.replaceChildren(term.element);
}

/**
 * A session being taken back, from the request until its replay has been parsed.
 *
 * What the supervisor says about it arrives three ways at once: the answer, the replay on
 * a channel, and events. None is ordered against the others, so each is noted here and the
 * pane goes live when the answer and the end of the replay are both in.
 */
interface TakingBack {
  sessionId: string;
  answered: boolean;
  /** xterm has read up to the boundary, or there is no boundary coming. */
  parsed: boolean;
  /** The last thing an event said about unechoed input, which is newer than the answer. */
  secureInput: boolean | null;
  /** What was said of its shell's marks before there was a pane to say it of, oldest first. */
  integration: api.PaneIntegrationEvent[];
  /** Sent to the pane before there was a session to send it to, and whether by the user. */
  held: { bytes: Uint8Array; typed: boolean }[];
  /** What the pane is told once the replay is in, unless it ended first. */
  notice: string | null;
  /** The session's end, or this window's loss of it, to be handled when the replay is in. */
  ended: (() => void) | null;
  /** Make the pane live, if everything it waits on is in. */
  settle: () => void;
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
 *
 * Not while a session is being taken back: its screen is on the way, laid out for the
 * size that was asked for. The pane is fitted again when it has arrived.
 */
function safeFit(handles: Handles, host: HTMLElement): boolean {
  if (handles.disposed || handles.takingBack || handles.arriving) return false;
  if (host.clientWidth < 2 || host.clientHeight < 2) return false;
  try {
    if (handles.held) {
      const room = drawHeld(handles.term, handles.fit, handles.held.grid, handles.held.fontSize);
      if (!room) return false;
      const was = handles.held.room;
      handles.held.room = room;
      const target = writableBackendId(handles);
      if (target && (was?.cols !== room.cols || was.rows !== room.rows)) {
        void api.ptyResize(target, room.cols, room.rows);
      }
      return true;
    }
    handles.fit.fit();
    const target = handles.letGo ? writableBackendId(handles) : null;
    if (target) {
      // Said even where the fit changed nothing: tmux was last told another size.
      handles.letGo = false;
      void api.ptyResize(target, handles.term.cols, handles.term.rows);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Tell a pane's drawing whether the pane is on screen.
 *
 * Not while its terminal is in another host: a pane being moved to another tab reaches here
 * before its mount effect has brought the element over, and that effect calls this again.
 */
function followSight(paneId: string, host: HTMLElement, shown: boolean): void {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed || !host.contains(handles.term.element ?? null)) return;
  if (shown) handles.drawing.show(() => safeFit(handles, host));
  else handles.drawing.hide();
}

// ------------------------------------------------------------- lazy addons
//
// Two of xterm's addons used to be constructed at every pane's mount and belong to
// features most panes never use: search, which needs an overlay somebody opened, and
// inline images, which need a program that emits sixel or iTerm2's protocol. Both are
// now fetched with a dynamic `import()` at first use and attached per pane on demand.
// `SerializeAddon` deliberately is not — see the comment at its `loadAddon` — and the
// renderer addons cannot be: one of them is the pane's own first paint.
//
// docs/PERFORMANCE.md carries the before/after this bought, measured per process.

/**
 * The search addon's constructor, once its module has arrived. Module-level rather
 * than per pane because the code is one copy however many panes search; each pane
 * still gets its own instance, attached in `searchAddonFor`.
 */
let searchAddonCtor: (typeof import("@xterm/addon-search"))["SearchAddon"] | null = null;
let searchAddonLoad: Promise<void> | null = null;

/**
 * Start fetching the search addon, idempotently.
 *
 * Called when a search *opens* — the ⌘F overlay or the scrollback mode's `/` — which
 * is a keystroke or more before the first query can exist. That gap is what makes the
 * lazy load invisible: by the time `searchInPane` needs the constructor, it is there.
 */
function loadSearchAddon(): Promise<void> {
  searchAddonLoad ??= import("@xterm/addon-search").then(
    (module) => {
      searchAddonCtor = module.SearchAddon;
    },
    () => {
      // A failed fetch is not a verdict on the next one. Cleared so the next search
      // open tries again instead of remembering a transient failure for ever.
      searchAddonLoad = null;
    },
  );
  return searchAddonLoad;
}

// The overlay's open flag is the earliest signal a search is coming. Subscribed at
// module level rather than in the component, because every pane shares one module and
// the fetch should start once, on the flag's edge, whichever pane is active.
useWorkspace.subscribe((state, previous) => {
  if (state.searchOpen && !previous.searchOpen) void loadSearchAddon();
});

/**
 * This pane's search addon, attaching it if the module is here, or null.
 *
 * Null means "not yet": the module fetch has been kicked and the caller should answer
 * as it would for no match. `searchInPane` is synchronous all the way to the keymap,
 * so waiting is not an option — and does not need to be, because the open-triggers
 * above start the fetch before a query can be typed.
 */
function searchAddonFor(handles: Handles): SearchAddon | null {
  if (handles.disposed) return null;
  return attachSearch(handles);
}

/**
 * The half of the above that is about a terminal rather than about a pane.
 *
 * A pane holds one terminal, so today this is only ever reached with that one. It is split
 * out because the addon holds the cursor a `findNext` advances and the decorations it
 * paints, so a pane that grew a second terminal would need a second addon rather than a
 * shared one walking two buffers at once, which is what the deleted prototype's card
 * terminals needed, and is the shape to reach for if a pane ever holds more than one again.
 */
function attachSearch(target: { term: Terminal; search: SearchAddon | null }): SearchAddon | null {
  if (!target.search) {
    if (!searchAddonCtor) {
      void loadSearchAddon();
      return null;
    }
    const addon = new searchAddonCtor();
    target.term.loadAddon(addon);
    target.search = addon;
  }
  return target.search;
}

/** Where the image addon stands for one pane. Every value is an observation. */
export type ImageAddonState =
  /** The DOM renderer is drawing this pane; the addon is skipped outright. */
  | "off"
  /** Watching the byte stream; no image-bearing sequence has arrived. */
  | "idle"
  /** An introducer arrived; the module is being fetched and bytes are held. */
  | "loading"
  /** The addon is attached and images render. */
  | "attached"
  /** The load or attach failed; output flows, images do not. */
  | "failed";

/** One fetch of the module for the whole window, however many panes trigger it. */
let imageAddonModule: Promise<typeof import("@xterm/addon-image")> | null = null;

const ESC = 0x1b;

/**
 * The iTerm2 inline-image introducer after its ESC: `]1337;File=`. OSC 1337 also
 * carries SetUserVar and friends, which is why the match runs through `File=` instead
 * of stopping at the number.
 */
const IIP_INTRO = [0x5d, 0x31, 0x33, 0x33, 0x37, 0x3b, 0x46, 0x69, 0x6c, 0x65, 0x3d];

/**
 * The most bytes the gate will withhold as a *possible* introducer still arriving.
 *
 * A chunk can end mid-introducer — the same boundary problem the OSC scanner in
 * terminal-core guards against, one level up — and those bytes must be withheld, not
 * written: xterm resolves a sequence's handlers when the sequence starts, so letting
 * `ESC P 0;` into the parser and loading the addon when the `q` arrives would attach
 * the addon one sequence too late and lose the image that asked for it. Sixteen
 * covers the eleven-byte iTerm2 prefix and any sixel introducer a real encoder emits;
 * a parameter run long enough to defeat it is written through, and the cost of losing
 * that wager is one undetected image, never lost or reordered bytes.
 */
const INTRO_CARRY = 16;

const isSixelParam = (byte: number) => (byte >= 0x30 && byte <= 0x39) || byte === 0x3b;

/** Whether `buf` contains a complete sixel or iTerm2 image introducer. */
function hasImageIntro(buf: Uint8Array): boolean {
  let i = buf.indexOf(ESC);
  while (i !== -1 && i + 1 < buf.length) {
    const next = buf[i + 1];
    if (next === 0x50 /* P — DCS */) {
      // Sixel is parameters then a bare `q`. The other DCS strings a program sends —
      // vim's DECRQSS startup queries, XTGETTCAP — put an intermediate (`$`, `+`)
      // before their final byte, and tmux passthrough opens with `t`, so requiring
      // digits-or-semicolons-then-q keeps all of them from paying for the addon.
      let j = i + 2;
      while (j < buf.length && isSixelParam(buf[j]!)) j += 1;
      if (j < buf.length && buf[j] === 0x71 /* q */) return true;
    } else if (next === 0x5d /* ] — OSC */) {
      let k = 1;
      while (k < IIP_INTRO.length && i + 1 + k < buf.length && buf[i + 1 + k] === IIP_INTRO[k]) {
        k += 1;
      }
      if (k === IIP_INTRO.length) return true;
    }
    i = buf.indexOf(ESC, i + 1);
  }
  return false;
}

/**
 * Where an *unfinished possible* introducer starts in `buf`'s tail, or `buf.length`.
 *
 * "Possible" is exact: a bare ESC at the very end, `ESC P` with its parameters running
 * off the end and no final byte yet, or a strict prefix of the iTerm2 `]1337;File=`
 * that the chunk ends inside. Each needs the next read to decide, so each is withheld
 * rather than written. Anything already decided — a DCS whose final byte arrived and
 * is not `q`, an OSC that diverged from `File=` — is not ambiguous and flows through;
 * the shell's own `133;` prompt marks diverge at their fourth byte and are only ever
 * delayed by one read when a chunk ends exactly inside one.
 */
function ambiguousTailStart(buf: Uint8Array): number {
  for (let p = Math.max(0, buf.length - INTRO_CARRY); p < buf.length; p += 1) {
    if (buf[p] !== ESC) continue;
    if (p + 1 === buf.length) return p;
    const next = buf[p + 1];
    if (next === 0x50 /* P */) {
      let j = p + 2;
      while (j < buf.length && isSixelParam(buf[j]!)) j += 1;
      if (j === buf.length) return p;
    } else if (next === 0x5d /* ] */) {
      let k = 1;
      while (k < IIP_INTRO.length && p + 1 + k < buf.length && buf[p + 1 + k] === IIP_INTRO[k]) {
        k += 1;
      }
      if (k < IIP_INTRO.length && p + 1 + k === buf.length) return p;
    }
  }
  return buf.length;
}

/** How long output waits for the decoder. It is a few kilobytes to compile, in milliseconds; past a
 * second a pane with its text and no image is better than one that shows nothing. */
const DECODER_WAIT_MS = 1000;

/**
 * Wait until `addon` can decode a Sixel. It compiles its decoder after it is loaded, drops every
 * image that comes before that, and offers nothing public to wait on (0.9.0), so this reads its
 * private field. Were that renamed, every first image would wait out the second above, and
 * `draws_the_inline_images_it_held…` in `drawing.dom.test.ts` would fail.
 */
async function sixelDecoder(addon: unknown): Promise<void> {
  const handler = (addon as { _handlers?: Map<string, { _dec?: unknown }> })._handlers?.get("sixel");
  const until = performance.now() + DECODER_WAIT_MS;
  while (handler && !handler._dec && performance.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 4));
  }
}

/**
 * The pane's write path for PTY bytes, loading the image addon on first evidence.
 *
 * The addon used to be constructed at mount for every non-DOM pane, which made every
 * pane carry it for the panes that would ever see an image. The parser cannot be the
 * trigger — xterm resolves a sequence's handlers when the sequence *starts*, so a
 * handler that loaded the addon mid-sequence would lose the image that asked for it.
 * The write path can be: the introducer is spotted before the bytes reach the parser,
 * the chunk and everything after it are held while the module is fetched, and the
 * flush replays them in order once its decoder is ready — so the first image renders,
 * through an addon that did not exist when its bytes arrived. A read that ends *inside* a possible introducer
 * is withheld at the ambiguous suffix until the next read decides it, for the same
 * reason: written through, its sequence would already own its handlers.
 *
 * The costs, stated: until an image arrives each chunk is scanned (a native
 * `indexOf` for ESC, a byte or two of comparison per hit, and a copy only on the
 * read after an ambiguous tail), and during the one fetch Tervin's own banner
 * writes — which go straight to `term.write` — could land ahead of held program
 * bytes. The fetch is one microtask once the module is cached, and banners mark
 * session boundaries, not program output.
 *
 * Exported for its tests, which drive it with a real `Terminal` and real sequences —
 * the mounted-app path can only ever exercise the `off` arm, because jsdom pins the
 * DOM renderer.
 */
export class ImageAddonGate {
  state: ImageAddonState;
  /** Reads waiting for the addon, and Tervin's own writes that have to follow them. */
  private held: (() => void)[] = [];
  /**
   * Bytes withheld because the last read ended inside a possible introducer. At most
   * `INTRO_CARRY` of them, and they are genuinely unwritten — the next read decides
   * whether they open an image or were ordinary output that happened to end in ESC.
   */
  private pending: Uint8Array | null = null;
  private disposed = false;
  /** Called once bytes held for the addon have been written, which is after they arrived. */
  onReleased: () => void = () => {};
  /** Called when xterm would not take output, which is then gone: see `put`. */
  onRefused: () => void = () => {};

  constructor(
    private readonly term: Terminal,
    allowed: boolean,
  ) {
    // The DOM renderer gets no addon and therefore no scan: same decision, same
    // reason as before the gate existed — no canvas to composite into, and the
    // likely crash suspect if the pane got to `dom` by falling back.
    this.state = allowed ? "idle" : "off";
  }

  /** `parsed` is called once xterm has read `bytes`, but for the few that may be withheld. */
  write(bytes: Uint8Array, parsed?: () => void): void {
    if (this.state === "loading") {
      this.held.push(() => this.put(bytes, parsed));
      return;
    }
    if (this.state !== "idle") {
      this.put(bytes, parsed);
      return;
    }

    // Rejoin whatever the last read withheld, so an introducer split across reads is
    // one introducer here. The copy only happens on the read after an ambiguous tail,
    // which ordinary output almost never produces.
    let buf = bytes;
    if (this.pending) {
      buf = new Uint8Array(this.pending.length + bytes.length);
      buf.set(this.pending);
      buf.set(bytes, this.pending.length);
      this.pending = null;
    }

    if (hasImageIntro(buf)) {
      this.state = "loading";
      this.held.push(() => this.put(buf, parsed));
      void this.attach();
      return;
    }

    const holdFrom = ambiguousTailStart(buf);
    if (holdFrom === buf.length) {
      this.put(buf, parsed);
      return;
    }
    this.put(buf.subarray(0, holdFrom), parsed);
    // `slice`, not `subarray`: the withheld bytes outlive this call, and the caller
    // owns the buffer they view.
    this.pending = buf.slice(holdFrom);
  }

  /**
   * xterm refuses a write once 50 MB wait, and then those bytes are gone. The host has a program
   * wait long before that, except where it cannot: a pane kept by an older daemon, a tmux pane.
   */
  private put(bytes: Uint8Array, parsed?: () => void): void {
    try {
      this.term.write(bytes, parsed);
    } catch {
      parsed?.();
      this.onRefused();
    }
  }

  /**
   * `term.write`, behind every read given to `write` so far. Straight to the terminal, it
   * would land ahead of reads held here for the addon (#187, finding 12).
   */
  writeAfter(text: string, then?: () => void): void {
    if (this.state === "loading") this.held.push(() => this.term.write(text, then));
    else this.term.write(text, then);
  }

  /** Drop what is held and let a late-resolving fetch fall through harmlessly. */
  dispose(): void {
    this.disposed = true;
    this.held = [];
    this.pending = null;
  }

  private async attach(): Promise<void> {
    let attached = false;
    try {
      imageAddonModule ??= import("@xterm/addon-image");
      const { ImageAddon } = await imageAddonModule;
      if (!this.disposed) {
        const addon = new ImageAddon({
          // Bounded, because a program can emit images faster than they are
          // scrolled away and this is a per-pane cost.
          storageLimit: 48,
          enableSizeReports: true,
          sixelSupport: true,
          iipSupport: true,
        });
        this.term.loadAddon(addon);
        await sixelDecoder(addon);
        attached = true;
      }
    } catch {
      // Images are additive; a failure here must not stop the pane's output. The
      // state remembers it so the stream is not re-scanned for a module that is not
      // coming — and so nothing anywhere claims images work in this pane.
    }
    this.state = attached ? "attached" : "failed";
    // In order, whatever happened: these bytes are the program's output and the
    // introducer that started the fetch is at the front of them.
    const held = this.held;
    this.held = [];
    if (!this.disposed) {
      for (const next of held) next();
      this.onReleased();
    }
  }
}

/**
 * What the lazy addons have actually done for one pane.
 *
 * For the tests that hold the laziness to its word — a claim like "not loaded until
 * first use" needs somewhere to read "not loaded" from that is not a mock.
 */
export function paneLazyAddons(paneId: string): { search: boolean; images: ImageAddonState } | null {
  const handles = handlesByPane.get(paneId);
  if (!handles) return null;
  return { search: handles.search !== null, images: handles.images.state };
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
  // Null while the addon's module is still arriving, which reads as "no match yet" —
  // the same answer an in-progress regex gets below, and honestly so: no search has
  // been made. The overlay re-runs on every keystroke and the fetch was started when
  // the search opened, so in practice the constructor beats the first character.
  const search = searchAddonFor(handles);
  if (!search) return false;
  const opts = {
    regex: options.regex ?? false,
    caseSensitive: options.caseSensitive ?? false,
    wholeWord: options.wholeWord ?? false,
    // Hex constants rather than tokens: xterm.js paints these into its own canvas and
    // never parses CSS, so a `var(--foreground)` here would resolve to nothing.
    decorations: {
      matchBackground: SEARCH_MATCH.match,
      matchOverviewRuler: SEARCH_MATCH.match,
      activeMatchBackground: SEARCH_MATCH.active,
      activeMatchColorOverviewRuler: SEARCH_MATCH.active,
    },
  };
  const run = (addon: SearchAddon): boolean => {
    try {
      return forward ? addon.findNext(query, opts) : addon.findPrevious(query, opts);
    } catch {
      // An in-progress regex such as `[` is a parse error rather than a failure worth
      // surfacing, because the user is still typing.
      return false;
    }
  };
  // The pane's one terminal, which holds every row of it: a Block's rows are drawn where the
  // shell wrote them, with the card's decorations over them, so there is no second buffer a
  // match could be in. The deleted prototype had one per finished Block and this ran each of
  // their addons in turn, at a `findNext` per card per keystroke.
  return run(search);
}

/** Take a find's marks off the grid, whichever of the two drew them. */
function clearDrawn(paneId: string): void {
  // `?.` on the addon too: a pane that was never searched has no decorations to clear.
  handlesByPane.get(paneId)?.search?.clearDecorations();
  endPattern(paneId);
}

export function clearSearch(paneId: string): void {
  clearDrawn(paneId);
  findStops.delete(paneId);
  forgetTexts();
  setCurrentFind(paneId, null);
}

/** Where each pane's find bar stands: a card's line, or the grid. */
const findStops = new Map<string, { query: string; stop: FindStop | null; grid: boolean }>();

/** What one press of the find bar found: whether anything, in how many commands, and on screen. */
export interface FindResult {
  found: boolean;
  /** Finished commands (cards) with a match. */
  commands: number;
  /** The grid has a match: the running command or the prompt. */
  onScreen: boolean;
  /** Finished commands with output this did not look at. */
  inPart: number;
}

const findResult = (paneId: string, matches: CardMatch[], onScreen: boolean): FindResult => ({
  found: matches.length > 0 || onScreen,
  commands: commandsMatched(matches),
  onScreen,
  inPart: historyCards(paneId).filter(searchedInPart).length,
});

/** Move the find bar's place in a pane, and draw it. */
export function standAt(paneId: string, query: string, stop: FindStop | null, grid: boolean): void {
  // A card's match is drawn by the card; the grid's by the addon, cleared while a card holds it.
  if (stop?.kind === "card") handlesByPane.get(paneId)?.search?.clearDecorations();
  findStops.set(paneId, { query, stop, grid });
  setCurrentFind(paneId, stop?.kind === "card" ? { key: stop.key, line: stop.line } : null);
  if (stop?.kind === "card") void reveal(paneId, stop);
}

/**
 * The same find once the text of long commands has been read, or null when there was none to
 * read. It counts again and does not move, unless there was nowhere to stand before.
 */
export async function findInStored(paneId: string, query: string, options: SearchOptions): Promise<PatternResult> {
  if (!(await loadTexts(paneId))) return null;
  if (options.regex) return findPattern(paneId, query, options, false);
  const held = findStops.get(paneId);
  if (held?.query !== query || patternOn(paneId) !== null) return null;
  const matches = cardMatches(historyCards(paneId), query, options);
  if (!held.stop) standAt(paneId, query, firstStop(matches, held.grid), held.grid);
  return findResult(paneId, matches, held.grid);
}

/** `stopped`: the pattern ran past its time. Null where another find took its place. */
export type PatternResult = FindResult | "stopped" | null;

/**
 * {@link findInPane} for a regular expression, which runs in a thread of its own
 * (`terminal/patternfind.ts`). Without `restart` it counts again, and moves only from nowhere.
 */
export async function findPattern(paneId: string, query: string, options: SearchOptions, restart: boolean): Promise<PatternResult> {
  const term = paneTerminal(paneId);
  const pattern = patternOf(query, options);
  if (!term || !pattern) return null;
  // A find that waited for the store, and whose place another took meanwhile.
  if (!restart && patternOn(paneId) !== String(pattern)) return null;
  if (restart) {
    clearDrawn(paneId);
    standAt(paneId, query, null, false);
  }
  const answer = await findByPattern(paneId, term, cardLines(historyCards(paneId)), pattern);
  const held = findStops.get(paneId);
  if (answer === "superseded" || held?.query !== query) return null;
  if (answer === "stopped") return "stopped";
  if (held.stop) {
    findStops.set(paneId, { ...held, grid: answer.onGrid });
  } else {
    if (answer.onGrid) stepOnGrid(paneId, term, true, true);
    standAt(paneId, query, firstStop(answer.matches, answer.onGrid), answer.onGrid);
  }
  return findResult(paneId, answer.matches, answer.onGrid);
}

/** One step through what {@link findPattern} last found, which runs no pattern. */
export function stepPattern(paneId: string, query: string, forward: boolean): void {
  const term = paneTerminal(paneId);
  const held = findStops.get(paneId);
  if (!term || held?.query !== query) return;
  const stop = nextStop(patternMatches(paneId), held.stop, forward, held.grid);
  if (stop?.kind === "grid") stepOnGrid(paneId, term, forward, false);
  standAt(paneId, query, stop, held.grid);
}

/**
 * Find text across a pane's finished commands and its grid (spec 049, `terminal/historyfind.ts`).
 *
 * `restart` is a new query: it lands on the grid when the grid has a match and on the newest
 * matching card otherwise. A step walks the cards oldest to newest and then the grid.
 */
export function findInPane(
  paneId: string,
  query: string,
  forward: boolean,
  options: SearchOptions,
  restart: boolean,
): FindResult {
  endPattern(paneId);
  const matches = cardMatches(historyCards(paneId), query, options);
  const held = findStops.get(paneId);
  let grid = held?.grid ?? false;
  let stop: FindStop | null;
  if (restart || !held || held.query !== query) {
    grid = searchInPane(paneId, query, true, options);
    stop = firstStop(matches, grid);
  } else {
    stop = nextStop(matches, held.stop, forward, grid);
    if (stop?.kind === "grid") grid = searchInPane(paneId, query, forward, options);
  }
  standAt(paneId, query, stop, grid);
  return findResult(paneId, matches, grid);
}

/**
 * Which panes a search across panes can actually read.
 *
 * Asked separately from the search (`terminalsearch.ts`) because "nothing matched" and "there was
 * nothing to look in" are different facts, and a result list that drew them the same way
 * would be reporting an absence in something nothing read. A tab that has never been on
 * screen has no terminal mounted at all, so its panes are not in here — which is the
 * honest scope of the word "every" above, and the reason this is exported rather than
 * counted from the store.
 */
export function searchablePanes(): string[] {
  return [...handlesByPane].filter(([, h]) => !h.disposed).map(([paneId]) => paneId);
}

/** Whether a pane's cards are out of view, because what is running fills the pane. */
export function cardsAreCovered(paneId: string): boolean {
  return Boolean(columnsByPane.get(paneId)?.hidden);
}

/** A pane's terminal, for the search across panes to read, or null once it has closed. */
export function paneTerminal(paneId: string): Terminal | null {
  const handles = handlesByPane.get(paneId);
  return handles && !handles.disposed ? handles.term : null;
}

/**
 * What is selected in this pane, whichever of its terminals holds it.
 *
 * A pane holds one terminal again, so the answer is that one. The indirection stays because
 * the question it answers is real whenever a pane holds more than one: xterm does not clear
 * one terminal's selection when another takes one, so "the live one first" would report a
 * selection the user had moved on from. That is what the deleted prototype's card terminals
 * made true, and `handles.selectionFrom` is still recorded against it.
 */
export function selectionInPane(paneId: string): string {
  const handles = handlesByPane.get(paneId);
  if (!handles) return "";
  return selectionSource(handles).getSelection();
}

/** The terminal a pane's selection belongs to, validated as one it still has. */
function selectionSource(handles: Handles): Terminal {
  // The live terminal is the only one a pane has, so a recorded source that is not it names
  // a terminal this pane no longer holds, and reading a selection off a disposed terminal is
  // reading whatever it left behind.
  return handles.selectionFrom === handles.term ? handles.selectionFrom : handles.term;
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
  if (!prompt || prompt.far) return null;

  const buffer = handles.term.buffer.active;
  if (buffer.type !== "normal") return null;
  if (buffer.baseY + buffer.cursorY !== prompt.marker.line) return null;

  const row = buffer.getLine(prompt.marker.line);
  if (!row) return null;
  if (buffer.cursorX <= prompt.col) return "";
  return row.translateToString(false, prompt.col, buffer.cursorX);
}

/** What became of text a picker handed to {@link writeToPane}. */
export type PaneWrite = "written" | "noShell" | "notOneLine" | "controlCharacter";

/** C0, DEL and C1: the code points a terminal and a line editor act on rather than type. */
const CONTROL_CHARACTER = /[\x00-\x1f\x7f-\x9f]/;

/**
 * Type text at a pane's prompt, and send nothing with it: no Return, no other key.
 *
 * Text holding a `\r` or `\n` is refused whole, because each one written to a prompt is
 * a Return nobody pressed: the text was written at one time and read at another, so
 * pressing Return is the user's. This is the one place that holds the rule, so a picker
 * handed a recorded multi-line command cannot run its first line by inserting it.
 *
 * Text holding any other control character is refused whole too, because a line editor
 * reads each as a key, and a Return is not the only key that runs the line: zsh's Ctrl-O
 * does (`a_line_ending_in_ctrl_o_runs_in_a_real_zsh_without_a_return` in
 * `terminal-core/tests/pty_roundtrip.rs`). By class rather than by the bytes known to run,
 * because a list of named bytes is a list the next keymap falsifies; `tervin ctl
 * send-text` refuses the same class for the same reason.
 *
 * It writes no key of its own either, DEL included: what a DEL erases is decided by the
 * receiving editor's binding and mode, which Tervin cannot see, so the completion menu
 * types only the rest of a word and never replaces one (pane-writes review round 2).
 *
 * **It sends the text and nothing else**, bracketed-paste markers included. A printable
 * character is read through the person's own bindings (under `bindkey k accept-line` a
 * fill holding `k` runs the line, pane-and-file-writes review round 3), and a frame was
 * tried for that and adds two ESCs, each a key in some editor: xterm's paste mode is the
 * last program's request, so a nested zsh killed with SIGKILL leaves it on for bash 3.2,
 * whose vi-mode Readline read the frame's ESC as leaving insert mode and the `dd` inside
 * it as deleting the line (round 4). No terminal-side signal says which editor will read
 * the bytes. So the text arrives exactly as if the person typed it, and what their line
 * editor does with typed text, their key bindings included, is their configuration, which
 * Tervin neither reads nor overrides.
 *
 * The answer says which refusal it was, so a caller's notice can say the right one:
 * `noShell` is a pane with no reachable shell, knowable here and now.
 * {@link paneWriteRefusal} is the sentence for each.
 */
export function writeToPane(paneId: string, text: string): PaneWrite {
  const field = handlesByPane.get(paneId)?.field;
  if (field?.takes) return field.insert(text) ? "written" : "controlCharacter";
  const refused = paneTextRefusal(text);
  if (refused !== null) return refused;
  return submitToPane(paneId, text) ? "written" : "noShell";
}

/**
 * {@link writeToPane}, for words that come after the press that asked for them (#1037): the host looks
 * at the pane once more and refuses where its shell is not reading a line. Settles with its answer.
 */
export function writeAtPrompt(paneId: string, text: string): Exclude<PaneWrite, "written"> | Promise<void> {
  const field = handlesByPane.get(paneId)?.field;
  if (field?.takes) return field.insert(text) ? Promise.resolve() : "controlCharacter";
  // Not while a line of the field's own is on its way there.
  return field?.sending ? "noShell" : onTheShellsLine(paneId, text);
}

/** {@link writeAtPrompt}, past a text field that is drawn. */
function onTheShellsLine(paneId: string, text: string): Exclude<PaneWrite, "written"> | Promise<void> {
  const refused = paneTextRefusal(text);
  if (refused !== null) return refused;
  const handles = handlesByPane.get(paneId);
  const target = handles && writableBackendId(handles);
  if (!target) return "noShell";
  handles.tab.release();
  return api.dictationType(target, text);
}

/** Move what is in the field to the shell's own line, with no Return. Answers why it was not. */
async function fieldToShell(paneId: string, text: string): Promise<StringKey | null> {
  const wrote = onTheShellsLine(paneId, text);
  if (wrote === "notOneLine") return "commandField.refused.shellLines";
  if (wrote === "controlCharacter") return "commandField.refused.control";
  if (wrote === "noShell") return "commandField.refused.shell";
  return wrote.then(
    () => null,
    () => "commandField.refused.shell" as const,
  );
}

/** Go to the pane's text field, or from it to the shell's own line. False where there is no field. */
export const toggleCommandField = (paneId: string): boolean =>
  handlesByPane.get(paneId)?.field.toggle((text) => fieldToShell(paneId, text)) ?? false;

/** The text field covers `px` of the pane's foot. {@link FOOT_KEPT_MS} says when that ends. */
function setFoot(paneId: string, px: number): void {
  const handles = handlesByPane.get(paneId);
  if (!handles) return;
  clearTimeout(handles.footTimer);
  const write = () => {
    if (handles.disposed || handles.foot === px) return;
    handles.foot = px;
    handles.term.refresh(0, 0);
  };
  if (px === 0) handles.footTimer = setTimeout(write, FOOT_KEPT_MS);
  else write();
}

/**
 * What completes `line`, for a Tab in the text field. Asked as {@link askForTab} asks: with no
 * network and no `--help`, which only the key that asks for them brings.
 */
function completeInField(paneId: string, line: string): void {
  const field = handlesByPane.get(paneId)?.field;
  const cwd = useWorkspace.getState().panes[paneId]?.cwd ?? null;
  api.shellComplete(line, cwd, true).then(
    (answer) => {
      if (!field?.takes || field.line !== line) return;
      useWorkspace.getState().setCompletionMenu({ paneId, line, cwd, answer });
    },
    (e) => useWorkspace.getState().pushNotice(describeError(e)),
  );
}

/** Give a pane the keyboard: its text field, where that is there and has it, and its terminal otherwise. */
function focusPane(paneId: string): void {
  const handles = handlesByPane.get(paneId);
  if (handles && !handles.field.focus()) handles.term.focus();
}

/**
 * The refusal {@link writeToPane} gives `text` whatever pane it is aimed at, or null for
 * text it would type.
 *
 * The one copy of the rule, newline first because its sentence says more. A caller that
 * decides whether to offer a fill at all asks this rather than restating it: the Ledger
 * kept half of it, the line-break half, and offered a row holding U+000F that the write
 * then refused. A pane with no shell is not here, because that is a fact about the moment
 * of the write and only the write can see it.
 */
export function paneTextRefusal(text: string): "notOneLine" | "controlCharacter" | null {
  if (/[\r\n]/.test(text)) return "notOneLine";
  if (CONTROL_CHARACTER.test(text)) return "controlCharacter";
  return null;
}

/**
 * What a caller says when {@link writeToPane} wrote nothing.
 *
 * A switch with no default, so an answer added to {@link PaneWrite} fails to compile here
 * until it has a sentence, rather than arriving at ten callers' ternaries as whichever
 * branch came last. `noShell` is the caller's, because which pane it can name differs by
 * caller; `notOneLine` is the caller's to replace, because a composer's way out of a
 * multi-line text is not a command line's.
 */
export function paneWriteRefusal(
  wrote: Exclude<PaneWrite, "written">,
  noShell: string,
  notOneLine: string = t("app.notice.notOneLine"),
): string {
  switch (wrote) {
    case "noShell":
      return noShell;
    case "notOneLine":
      return notOneLine;
    case "controlCharacter":
      return t("app.notice.controlCharacter");
  }
}

/**
 * Write bytes to a pane as they are, line breaks included: the one write that can submit.
 *
 * Two callers, each with consent given in full beforehand. `lib/steprunner.ts` appends
 * the carriage return to a sequence whose every line was listed (its header carries the
 * argument), and a `terminal.sendText` binding sends bytes its author wrote, `\r` and all.
 * A picker uses {@link writeToPane}.
 *
 * Answers whether the bytes were handed to a session.
 */
export function submitToPane(paneId: string, text: string): boolean {
  return submitStep(paneId, text) !== undefined;
}

/** Type a file's path and a space at a pane, with no Return, and answer why it was not typed. */
function putPath(paneId: string, path: string): string | null {
  const wrote = writeToPane(paneId, `${shellQuote(path)} `);
  return wrote === "written" ? null : paneWriteRefusal(wrote, t("picture.noPane"));
}

/** {@link submitToPane}, for a step: settles with the host's answer to the write. */
function submitStep(
  paneId: string,
  text: string,
  origin: number | null = null,
  triggerMatch: number | null = null,
): Promise<void> | undefined {
  const handles = handlesByPane.get(paneId);
  const target = handles && writableBackendId(handles);
  // Not while a line from the text field is on its way there, which this would join (#1032).
  if (!target || handles.field.sending) return undefined;
  handles.tab.release();
  return api.ptyWrite(target, new TextEncoder().encode(text), origin, triggerMatch);
}

/**
 * The bytes ⇧Enter should send, or null for a keystroke this does not claim.
 *
 * xterm sends a bare `\r` for Enter whether or not Shift is held, so ⇧Enter and Enter
 * are the same keystroke to every program in the pane. In a shell that is merely
 * redundant; in an agent CLI it means the prompt is submitted at the moment the user
 * meant to start a second line, and there is no way to type a paragraph. `ESC CR` is
 * what those CLIs read as a newline, and it is what Claude Code's `/terminal-setup`
 * configures iTerm2 and VS Code to send — this is the same arrangement, made by a
 * terminal that does not need to be configured into it.
 *
 * Sending it unconditionally is safe in the two shells that matter, and that was
 * checked on a real one rather than reasoned about: zsh binds `^[^M` to
 * `self-insert-unmeta`, which puts a literal newline in the line buffer — the multi-line
 * command you wanted — and bash's readline leaves the sequence unbound, where it does
 * nothing at all. Neither submits. Nothing that submitted before stops submitting,
 * because Enter itself is untouched.
 *
 * The modifier exclusions are not defensive noise. ⌘⇧Enter is `pane.zoom` and never
 * reaches here; ⌃ and ⌥ with Return are sequences a program may be listening for, and
 * claiming them would be this function deciding what they mean inside vim.
 *
 * Exported, and separate from the handler that calls it, because the decision is the
 * part worth pinning: a real xterm in jsdom would test that `attachCustomKeyEventHandler`
 * was called, not which keystrokes it answers.
 */
export function newlineWithoutSubmitting(event: KeyboardEvent): string | null {
  if (event.type !== "keydown") return null;
  if (event.key !== "Enter") return null;
  if (!event.shiftKey) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  return "\x1b\r";
}

/**
 * The session id this pane's input may be sent to, or null when there is none to reach.
 *
 * One place rather than a check at each write site, because "which pane do I write to"
 * has two answers that must never diverge: the id `pty_spawn` or `pty_attach` gave, and
 * whether this window can still reach the process behind it. A pane whose supervisor has
 * gone keeps the first and loses the second — the id is what its offer to look for the
 * session again is made with — so a site that read `backendPaneId` alone would be
 * sending keystrokes down a connection that has ended, once per character.
 */
function writableBackendId(handles: Handles): string | null {
  return handles.supervisorLost ? null : handles.backendPaneId;
}

/**
 * The id `pty_spawn` gave this pane's session, or null when it has none.
 *
 * Exported for the one caller that has to filter a backend event by pane and does not
 * live in a component: `block://finished` names a pane by the id the *host* generated,
 * the store keys panes by the id the UI generated before the shell existed, and this
 * module is where both are known. `pane://cwd` and `pane://integration` are subscribed
 * to inside this file for exactly that reason; a sequence runner cannot be.
 */
export function backendPaneId(paneId: string): string | null {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return null;
  return handles.backendPaneId;
}

/**
 * The colours a pane's terminal is actually rendering with, or null when it has none.
 *
 * Read off the live `Terminal` rather than recomputed from the store, which is the only
 * version of this question worth answering: a pane holding the right ids and handing
 * xterm the wrong object looks correct everywhere else. It is the seam
 * `terminal-profiles.dom.test.tsx` and `terminal-themesync.dom.test.tsx` assert through,
 * and it exists because since spec 20.4 the background is no longer the evidence — the
 * well is theme-owned, so two panes on different palettes paint the same viewport and
 * differ only in the sixteen colours and the foreground, none of which lands in the DOM
 * until something is printed.
 */
export function paneRenderedColours(paneId: string): Record<string, string> | null {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return null;
  return (handles.term.options.theme ?? null) as Record<string, string> | null;
}

/**
 * The same translation the other way round: the pane the store keys, for a pane the
 * host named.
 *
 * Every `trigger://*` event names a pane by the id `pty_spawn` generated, and a trigger
 * whose action is to run something has to reach a pane the *store* knows — `lib/
 * triggers.ts` gates against that pane's directory and submits into it. Null when no
 * open pane has that session, which is a pane closed between the match and the event
 * and is a refusal rather than a fallback: there is no second pane a command belongs in.
 *
 * A scan rather than a second map kept in step with this one. It is bounded by the
 * number of open panes, which is a handful, and it is paid only by a match that asks
 * for something.
 */
export function paneIdForBackendPane(backendId: string): string | null {
  for (const [paneId, handles] of handlesByPane) {
    if (!handles.disposed && handles.backendPaneId === backendId) return paneId;
  }
  return null;
}

/**
 * Whether the program in this pane has asked for bracketed paste, as xterm read it.
 *
 * Nothing that writes to a pane decides on this any more: it is the last program's
 * request, not the current editor's (#223). It stays so the tests that hold that claim can
 * see the mode they set really was read.
 */
export function paneFramesPaste(paneId: string): boolean {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return false;
  return handles.term.modes.bracketedPasteMode;
}

/**
 * The pane half of a step run's ports, wired to this module's registry.
 *
 * One object rather than three imports at the call site, because the three have to
 * describe the *same* pane: a run that observed one pane and submitted into another
 * would be gating commands against a shell that never sees them. Assembled here, where
 * all three come from one map.
 *
 * `submit` is `submitStep`, and `lib/steprunner.ts` appends the carriage return — see
 * that file's header, and `submitToPane` above.
 */
/**
 * Whether the pane's shell is reading a line and nobody has typed at this prompt. A key on its way to
 * the shell is not on the row yet, and a line submitted then would join it.
 */
export const paneAtPrompt = (paneId: string): boolean =>
  atEmptyPrompt(paneId) && !handlesByPane.get(paneId)?.prompt?.typed;

export const stepPaneAccess: PaneAccess = {
  observe: paneObservability,
  submit: submitStep,
  backendId: backendPaneId,
};

/**
 * Send what was typed in one pane to the others the broadcast covers.
 *
 * Here rather than in the mount effect so `handlesByPane` stays private to this module,
 * and beside `writeToPane` because it is the same act — bytes to a PTY — done to several
 * panes at once. It writes to shells the user is not looking at, and **nothing gates it**:
 * Tervin Rules classify a command a shell reports, and a keystroke is not a command yet.
 * The mark each member pane draws is the whole of the safety, and `Broadcast` in the store says
 * what stands in for it where a member is in a tab out of sight.
 *
 * Which panes those are, and which are skipped, is {@link broadcastTargets}.
 *
 * Keystrokes only. A paste does not come through here — {@link deliverPaste} carries it
 * to each pane separately, because bracketed-paste framing is a fact about the program
 * *receiving* it and the bytes xterm made for one pane are the wrong bytes for another.
 * Nor do the answers xterm writes back on a program's behalf, or mouse reports; `onData`
 * carries all three and the caller is what tells them apart.
 */
function broadcastWrite(fromPaneId: string, bytes: Uint8Array): void {
  if (fanningOut) return;
  if (broadcastHeldBySecureInput(fromPaneId)) return;
  for (const handles of broadcastTargets(fromPaneId)) {
    // Present by construction — a pane with no session is not a target — and checked
    // rather than asserted, because the alternative to a check here is a `!`.
    const target = writableBackendId(handles);
    if (target) void api.ptyWrite(target, bytes);
    if (target && handles.prompt) handles.prompt.typed = true;
  }
}

/**
 * Whether the fan-out from `fromPaneId` is stopped because a pane is reading a password.
 *
 * **This is the leak the secure-input signal exists to close, and it is the one that is
 * demonstrable today.** Type a `sudo` password into a pane under broadcast and the
 * keystrokes are duplicated into every other member — where echo is on, so the password
 * is drawn on those screens, captured into those panes' Blocks, and serialised into
 * their saved scrollback. The pane you typed it into is not echoing; the ones receiving
 * a copy of it are.
 *
 * Any member holding one stops all of it, in both directions, and that is deliberate.
 * Skipping only the secure panes would deliver the password to exactly the panes that
 * capture it, which is the whole failure; skipping only when the *source* holds one
 * would still type an ordinary command into a password prompt somewhere else in the
 * set. So the set is answered as a set: nothing goes anywhere while any pane in it is
 * reading a line it does not echo.
 *
 * The rail says so — the store's `BROADCAST_SECURE_INPUT_NOTICE` — because keystrokes
 * silently ceasing to arrive in three shells is not something the screen would otherwise
 * explain. It is raised from here rather than from a subscription, so the sentence exists
 * exactly while the refusal does.
 */
function broadcastHeldBySecureInput(fromPaneId: string): boolean {
  const state = useWorkspace.getState();
  const broadcast = state.broadcast;
  if (!broadcast?.paneIds.includes(fromPaneId)) return false;
  const held = broadcast.paneIds.some((id) => state.panes[id]?.secureInput);
  if (held) {
    // `pushNotice` drops a duplicate, so a held broadcast raises this once however many
    // keys are pressed against it.
    state.pushNotice(BROADCAST_SECURE_INPUT_NOTICE());
  } else {
    state.clearNotice(BROADCAST_SECURE_INPUT_NOTICE());
  }
  return held;
}

/**
 * The panes a broadcast from `fromPaneId` reaches, itself excluded.
 *
 * Empty unless the source is a member: typing in any other pane writes only where it was
 * typed, and a pane that has left the set stops fanning out at the same instant it stops
 * being marked.
 *
 * A member that cannot receive is skipped rather than counted: no terminal, a disposed
 * one, no session yet, or a shell the store has recorded as exited. The mark reads its
 * count the same way, so what it claims and what is delivered are the same number.
 */
function broadcastTargets(fromPaneId: string): Handles[] {
  const state = useWorkspace.getState();
  const broadcast = state.broadcast;
  if (!broadcast?.paneIds.includes(fromPaneId)) return [];
  const targets: Handles[] = [];
  for (const id of broadcast.paneIds) {
    if (id === fromPaneId) continue;
    const handles = handlesByPane.get(id);
    if (!handles || handles.disposed || handles.provisional || !writableBackendId(handles)) continue;
    // The store rather than the handle: a pane whose shell has ended keeps its backend id
    // until it is asked for a new session, and writing into that is writing into nothing.
    if (state.panes[id]?.exited) continue;
    // A member drawing an approval refuses this as it refuses its own typing.
    if (paneHoldsApproval(state, id)) continue;
    targets.push(handles);
  }
  return targets;
}

/**
 * True while {@link deliverPaste} is writing into the panes a broadcast covers.
 *
 * It pastes through each member's own terminal, which fires that member's `onData` — and
 * a member is itself a member, so without this each pane would fan the paste out to all
 * the others in turn and every shell would receive it once per pane in the set.
 */
let fanningOut = false;

/**
 * The terminal's "that came from the user" event, or null on an xterm that has none.
 *
 * `Handles.userInput` says why this is the signal and why nothing public will do. This is
 * the one place that reaches past the published API, so the reach is named, checked, and
 * allowed to fail: an xterm that has moved `coreService` returns null here, and the
 * broadcast then fans out nothing rather than fanning out cursor-position replies.
 */
function userInputEvent(term: Terminal): IEvent<void> | null {
  const core = (term as unknown as { _core?: { coreService?: { onUserInput?: unknown } } })._core;
  const event = core?.coreService?.onUserInput;
  return typeof event === "function" ? (event as IEvent<void>) : null;
}

/**
 * Whether every pane a paste made in `fromPaneId` would reach has bracketed paste on.
 *
 * This is the question `pasteNeedsConfirmation` is actually asking. Asked of the focused
 * pane alone it was the wrong question under broadcast: focus in zsh, which has bracketed
 * paste on, and a three-line paste is exempt — then the same paste lands in a member
 * running `docker exec … sh`, or dash, or a raw `ssh` to a host without it, whose tty is
 * in canonical mode and which runs every line of it. A gate skipped on the strength of an
 * observation about a different shell is the honesty rule's own example.
 *
 * `false` from a single member is enough, because the confirmation is about the worst
 * shell in the set rather than the average one.
 */
function bracketedPasteEverywhere(fromPaneId: string, ownMode: boolean): boolean {
  if (!ownMode) return false;
  return broadcastTargets(fromPaneId).every((h) => h.term.modes.bracketedPasteMode);
}

/**
 * Paste text into a pane, and into the panes a broadcast from it covers.
 *
 * Each terminal frames the text itself, which is the whole reason this exists rather than
 * letting the fan-out carry whatever bytes the source produced. `term.paste` adds the
 * bracketed-paste markers only when *that* pane's program asked for them, so a member
 * receives exactly what it would have received had the paste been made into it by hand —
 * markers if it asked for them, and none of the `[200~` litter at its prompt if it did
 * not. Newline normalisation is xterm's too, and doing it here would be a second copy of
 * a rule that is already written down once.
 *
 * The gate is the caller's. Nothing here asks whether the text is safe.
 */
function deliverPaste(fromPaneId: string, text: string): void {
  const source = handlesByPane.get(fromPaneId);
  if (!source || source.disposed || !source.backendPaneId) return;
  // The source still gets it — pasting a password into the prompt in front of you is
  // the thing you meant to do — and the fan-out does not, for the reason
  // `broadcastHeldBySecureInput` gives. A paste is the same leak as a keystroke and a
  // larger one.
  const targets = broadcastHeldBySecureInput(fromPaneId) ? [] : broadcastTargets(fromPaneId);
  fanningOut = true;
  try {
    source.term.paste(text);
    for (const handles of targets) handles.term.paste(text);
  } finally {
    fanningOut = false;
  }
}

/**
 * Put text into a pane the way a paste made in it would go, gate included.
 *
 * Two callers. The pane's own menu, whose Paste is a paste. And the paste-history picker,
 * which first holds an entry to {@link paneTextRefusal}, because the gate here counts `\n`
 * and nothing else: an entry ending in `\r`, with bracketed paste off, was one line to it
 * and a Return to the shell (pane-writes review round 1, finding 1). What reaches this
 * from the picker is one line with no control character in it, framed the way the pane's
 * program asked for and confirmed at the length ⌘V would confirm.
 *
 * Says which of the four things happened, because a caller that closes an overlay over
 * the pane needs to tell "it is in the pane" from "the pane is asking about it" from
 * "there was nothing to put it in" from "there is a pane and no shell this window can
 * reach behind it". The last is {@link writeToPane}'s `noShell`, decided by the same
 * {@link writableBackendId}: a pane whose supervisor is lost keeps its session id, and a
 * test of the id alone answered `sent` for a paste xterm then had nowhere to write
 * (pane-writes review round 2, finding 2).
 */
export function pasteIntoPane(
  paneId: string,
  text: string,
): "sent" | "asked" | "no-pane" | "noShell" {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return "no-pane";
  if (!writableBackendId(handles) || handles.field.sending) return "noShell";
  // Text in a field is not run by its line breaks, so there is nothing to ask about.
  if (handles.field.takes) return handles.field.insert(text) ? "sent" : "asked";
  const verdict = pasteNeedsConfirmation(
    text,
    bracketedPasteEverywhere(paneId, handles.term.modes.bracketedPasteMode),
  );
  if (verdict.needed) {
    // The pane owns the dialog, because the pane is where the answer is carried out.
    // A pane with no dialog mounted sends nothing rather than falling through to the
    // write this gate exists to stop.
    if (!handles.requestPasteConfirm) return "no-pane";
    handles.requestPasteConfirm({ text, reason: verdict.reason ?? "", lines: verdict.lines });
    return "asked";
  }
  deliverPaste(paneId, text);
  return "sent";
}

/**
 * Paste the clipboard into a pane, for the routes that raise no `paste` event: the pane's menu
 * and a paste click. Read here and handed over, so it is noted here as `onPaste` notes ⌘V's,
 * with the pane, which is what keeps a password out of the list. Then `pasteIntoPane`, for the
 * same framing and the same question.
 */
function pasteClipboard(paneId: string): void {
  // Asked for at a password question, it is not to land in a text field that came meanwhile, and
  // asked for in the field it is not a program's (#1032).
  const inField = () => handlesByPane.get(paneId)?.field.takes ?? false;
  const meant = inField();
  void navigator.clipboard.readText().then(
    (text) => {
      if (!text) return;
      noteClipboardText(text, paneId);
      if (inField() === meant) pasteIntoPane(paneId, text);
      else useWorkspace.getState().pushNotice(t("pane.paste.elsewhere"));
    },
    () => useWorkspace.getState().pushNotice(t("pane.paste.refused")),
  );
}

/** Keep the mouse from the programs in a pane, or give it back, and say which. */
export function togglePaneMouse(paneId: string | null): void {
  const term = paneId === null ? undefined : handlesByPane.get(paneId)?.term;
  const keep = !!term && !mouseKept(term);
  const done = !!term && keepMouse(term, keep);
  useWorkspace
    .getState()
    .pushNotice(t(!done ? "pane.mouse.none" : keep ? "pane.mouse.kept" : "pane.mouse.given"));
}

function paneMouseKept(paneId: string): boolean {
  const term = handlesByPane.get(paneId)?.term;
  return !!term && mouseKept(term);
}

/** What is selected in a pane's finished commands, which are the page's text and not xterm's. */
function selectedInCards(paneId: string): { text: string; covered: boolean } | null {
  const column = columnsByPane.get(paneId);
  return column ? selectedText(column, window.getSelection()) : null;
}

/** A pane's selection with the lines a program broke at the edge put back together. */
function joinedSelection(paneId: string): { text: string; joined: number; covered: boolean } | null {
  const handles = handlesByPane.get(paneId);
  if (!handles) return null;
  const { term } = handles;
  if (term.hasSelection()) {
    const grid = rejoinSelection(term);
    return grid && { ...grid, covered: handles.cover.isSelected() };
  }
  const cards = selectedInCards(paneId);
  return cards && { ...rejoin(cards.text.split("\n"), term.cols, cellWidth(term)), covered: cards.covered };
}

/** Show the next covered value on a pane's screen, from the bottom up (#981). */
export function showCovered(paneId: string | null): void {
  const cover = paneId === null ? null : handlesByPane.get(paneId)?.cover;
  if (!cover?.showNext()) useWorkspace.getState().pushNotice(t("cover.none"));
}

/** Copy it. Beside ⌘C rather than in it: a join is a judgement, and ⌘C copies what is there. */
export function copyJoined(paneId: string | null): void {
  const { pushNotice } = useWorkspace.getState();
  const found = paneId === null ? null : joinedSelection(paneId);
  if (!found?.joined) return pushNotice(t("pane.copy.joined.none"));
  void copyText(found.text, found.covered).then((wrote) => {
    if (wrote === undefined) return;
    pushNotice(wrote ? t("pane.copy.joined.done", { n: found.joined }) : t("pane.copy.refused"));
  });
}

/**
 * The command that reaches a remote pane's host again, or null where this window has none.
 *
 * A command counts only when it is `ssh` or `mosh`, the two a remote pane is opened with: the
 * snapshot it came from is a file, and anything else in it would run on this machine (#485).
 */
function hostCommand(pane: {
  program?: string;
  args?: string[];
  heldCommand?: HeldCommand;
}): HeldCommand | null {
  const command = pane.program
    ? { program: pane.program, args: pane.args ?? [] }
    : pane.heldCommand;
  return command && reachesHost(command.program) ? command : null;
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
 * A pane whose *supervisor* went away is the second case it accepts, and it is the
 * weaker of the two claims on purpose: nothing observed that session end, so a fresh
 * shell here may be running beside one that is still going. The pane's own strip offers
 * to look for that session first, and says what starting a new one leaves behind — this
 * is the answer for someone who has read that and wants a prompt anyway.
 *
 * Refused, too, for a pane that reached another host and has lost the command that did: the
 * only shell left to start is on this machine.
 *
 * Returns whether a spawn was sent, so a caller outside React can say why nothing
 * happened rather than appearing to do nothing.
 */
export function reconnectPane(paneId: string): boolean {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed || !handles.respawn) return false;
  const pane = useWorkspace.getState().panes[paneId];
  if (!pane?.exited && !pane?.supervisorLost) return false;
  // Nothing here reaches the host any more, and a spawn without it is a local shell (#435).
  if (pane.remote && !hostCommand(pane)) return false;
  // The session that ended. Cleared before the spawn so `startPty`'s own guard lets
  // it through, and so a late event naming the old session is ignored rather than
  // acted on as though it were about the new one.
  handles.backendPaneId = null;
  // And the gate on this pane's write paths, which the id it belonged to has just been
  // dropped: the new session is reachable by construction.
  handles.supervisorLost = null;
  // The reason belonged to that session too. A second `ssh` reaches a shell that was
  // started again and may answer differently, and carrying the sentence across would
  // have the pane describing a process that no longer exists.
  withdrawNoBlocks(paneId);
  // The other sentence, on the same argument: the new shell draws its own prompt and
  // has not yet failed to mark the end of one.
  withdrawUnplacedBlocks(paneId);
  handles.respawn();
  return true;
}

/**
 * Ask a supervisor whether it still has this pane's session, and take it back if so.
 *
 * The offer a pane makes after losing its supervisor, and the reason that loss is not
 * reported as an exit: there are three answers and only one of them means the session is
 * gone. A supervisor may still hold it, in which case this pane is showing a live shell
 * again; a supervisor may be listening and have never heard of the pane, which is the
 * session ending with the process that held it; or nothing may be listening at all,
 * which is a supervisor to start rather than a session to mourn. The backend says which,
 * and the pane repeats it rather than summarising.
 *
 * Refused for a pane that has not lost its supervisor, for the reason `reconnectPane` is
 * refused for a pane that has not exited: a second attach on a live pane would put two
 * streams into one terminal.
 */
export function reattachPane(paneId: string): boolean {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed || !handles.reattach) return false;
  if (!useWorkspace.getState().panes[paneId]?.supervisorLost) return false;
  handles.reattach();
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
  // One that is only arriving is saved by the window that has it, which knows whether it is at
  // a password prompt.
  if (!handles || handles.disposed || handles.provisional) return null;
  try {
    // The cards go first, as the terminal output they were read from, so a relaunch restores the
    // finished commands as well as the grid; they are no longer in the buffer to serialise. The
    // bound is on the two together: the grid, being the newest, takes its share first, and the
    // screen's own rows are always written, so its scrollback is the bound less them.
    // shortcut: a bound below the pane's height is exceeded by the difference; every caller passes 2,000.
    const grid = handles.serialize.serialize({ scrollback: Math.max(0, lines - handles.term.rows) });
    return cardsAsAnsi(handles.history.cards(), Math.max(0, lines - grid.split("\r\n").length)) + grid;
  } catch {
    // Serialising is a convenience, and a renderer in an odd state must not be able to
    // stop the session from being saved at all.
    return null;
  }
}

/** How long a leaving pane waits for a command's record. Its event comes within a few frames. */
const SETTLE_MS = 1500;

/** What `lib/windowmove.ts` asks of a pane that is leaving for another window (#980). */
const leavingPane: Leaving = {
  settled: async (paneId) => {
    const until = Date.now() + SETTLE_MS;
    for (;;) {
      const handles = handlesByPane.get(paneId);
      if (!handles || Date.now() >= until) return;
      const { startPairing: starts, ends } = handles;
      const open = ends.rows.size + ends.awaitingRow.size + ends.awaitingStart.size;
      if (starts.marked === starts.evented && open === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  },
  pack: (paneId) => {
    const handles = handlesByPane.get(paneId);
    return handles && !handles.disposed ? packPane(handles) : null;
  },
  letGo: (paneId) => {
    const handles = handlesByPane.get(paneId);
    if (handles) handles.backendPaneId = null;
  },
};

/** Move these to the window `to`, or all of them to one new window. The first that stays ends it. */
export async function sendToWindow(what: MoveWhat[], to: string | null): Promise<void> {
  for (const one of what) {
    to = await moveToWindow(one, to, leavingPane);
    if (to === null) return;
  }
}

/** These were let go outside this window: onto another of Tervin's, or a new one. */
export async function dropOutside(what: MoveWhat[]): Promise<void> {
  await sendToWindow(what, await windowUnderPointer());
}

/** A checkpoint's serialiser, and what to call for each pane whose output it saved. */
export interface Checkpoint {
  serialise: (paneId: string) => string | null;
  saved: (paneId: string) => void;
}

/**
 * What a checkpoint saves: `serialisePane` for every pane with unsaved output, and nothing for
 * any other, or null when there is none.
 *
 * A pane's mark goes when `saved` is called for it and not before, so a save that failed is
 * tried again by the next checkpoint (#436), and it stays if the pane wrote anything since this
 * call. `saveSession` skips a pane its serialiser answers null for, so an idle pane's saved row
 * is not rewritten every interval; a pane at a password prompt is skipped by `saveSession` as on
 * every other save.
 */
export function checkpointSerialiser(): Checkpoint | null {
  if (unsavedOutput.size === 0) return null;
  const due = new Map(unsavedOutput);
  return {
    serialise: (paneId) => (due.has(paneId) ? serialisePane(paneId) : null),
    saved: (paneId) => {
      if (unsavedOutput.get(paneId) === due.get(paneId)) unsavedOutput.delete(paneId);
    },
  };
}

/**
 * The Block cards this pane is drawing, or an empty list.
 *
 * A pane-shaped door onto `blockcards.ts`, which is keyed by terminal and knows nothing
 * about pane ids. It exists so that a caller with a pane id does not have to reach through
 * `handlesByPane` for a terminal it has no other use for, and it is what the pane's own
 * dom test asks the question through.
 *
 * Empty for a pane whose terminal has gone, which is "this pane is drawing no cards".
 */
export function paneCards(paneId: string): CardView[] {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return EMPTY_CARDS;
  return cardsOn(handles.term);
}

export function clearPane(paneId: string): void {
  const handles = handlesByPane.get(paneId);
  if (!handles) return;
  // The cards go before the rows do, because `term.clear()` disposes every marker in the
  // buffer and nothing afterwards can tell that from a scrollback trim: the registry would
  // re-anchor each card it held onto rows the Block never wrote. `clear()` calls
  // `clearAllMarkers()` *before* it shortens the buffer to one screen, so the "the buffer
  // holds every row it can" evidence a trim is read from is still true at the disposal,
  // which is what makes doing it here rather than at the disposal the only answer.
  // `draws_no_card_for_a_running_block_whose_rows_the_pane_was_cleared_of` holds it.
  disposeCardsOn(handles.term);
  clearGrid(handles.term);
  // ⌘K takes the finished commands' cards with it. The Blocks stay in History.
  handles.history.removeCards();
}

/**
 * One line of pane chrome, written into the terminal rather than drawn around it.
 *
 * Dim rather than coloured, and bracketed by rules rather than boxed: the terminal's
 * own text is what the user is reading, and a statement Tervin makes about it should
 * be legible without competing with it. `\r` before the `\n` because these are written
 * straight to xterm and not through a line discipline.
 */
function paneNote(text: string): string {
  return `\x1b[2m── ${text} ──\x1b[0m\r\n`;
}

/**
 * The line under output brought back from a saved session.
 *
 * Says two things and both are load-bearing. The output is from last time, and nothing
 * that produced it is running — a restored screen is otherwise indistinguishable from a
 * live one, and someone will believe a build is still going. It stays exactly this
 * plain until a pane can be observed reattaching, which is what `reattachedNotice` is
 * for: those are different facts and they must never be said in the same words.
 */
export function replayedBanner(): string {
  return `\r\n${paneNote("restored from your last session; nothing above is running")}`;
}

/**
 * The line under a reopened pane's old output (#563): what was closed, and that this is not it.
 *
 * Always drawn, with or without output above it, because the prompt below is a new shell in a
 * pane that looks like the closed one, and nothing that pane ran is running or was run again.
 */
function reopenedBanner(closedAt: number): string {
  return `\r\n${paneNote(
    `reopened; the pane closed at ${formatClock(new Date(closedAt).toISOString())} ended, nothing above is running, and this is a new shell`,
  )}`;
}

/**
 * Restored output, drawn faint so it reads as old (spec 055, US4).
 *
 * Dim is written in front of it and appended to every SGR inside it, because the output
 * resets its own attributes and a dim written once would end at the first `ESC[0m`. SGR
 * parameters apply in order, so dim is the last word of each and the colours before it are
 * kept. Only `ESC[` digits, `;` and `:` then `m` is SGR: `ESC[>4;2m` is a private sequence and
 * is left as it is. A row trimmed from the front can begin inside a sequence; a fragment has
 * no `ESC[` in front of it, so it is not matched and is drawn as the text it is.
 */
function faintRestored(saved: string): string {
  const faint = saved.replace(/\x1b\[([0-9;:]*)m/g, (_, params: string) =>
    params === "" ? "\x1b[0;2m" : `\x1b[${params};2m`,
  );
  return `\x1b[2m${faint}\x1b[0m`;
}

/**
 * The line under a restored pane's old output that says what the prompt below it is.
 *
 * A new process, started at the time on the line, never the one that wrote the output above:
 * the line `replayedBanner` draws says that output is over, and this one says what replaced it.
 * "After Tervin restarted" is true whether or not the Mac did; saying the Mac restarted needs
 * its boot time, which the host does not yet send (spec 055, FR-008).
 */
function newShellBanner(startedAt: string, program: string | null): string {
  const at = formatClock(startedAt);
  return paneNote(
    program
      ? `started again at ${at} after Tervin restarted, as a new process`
      : `a new shell, started ${at} after Tervin restarted`,
  );
}

/**
 * What a restored pane says about an agent session that was seen in it (spec 055, US6).
 *
 * Named and never typed: nothing is written to the new shell's input. The command is named only
 * for Claude Code, whose `--resume` takes the session id its transcript is named by, and for a
 * session Codex was seen to have open (`resumeCommand`); for any other no command has been
 * observed here, so none is named. Both strings were checked as short tokens when they were saved
 * and read (`session.ts`), so neither can carry an escape sequence.
 */
function restoredAgentBanner(agent: AgentSession, resume: string | null): string {
  if (resume) {
    return (
      paneNote(
        `a ${agent.runtimeId === "codex" ? "Codex" : "Claude Code"} session was seen in this pane before Tervin restarted; it was not continued`,
      ) +
      paneNote(`${resume} continues it`)
    );
  }
  return paneNote(
    `a ${agent.runtimeId} session (${agent.sessionId}) was seen in this pane before Tervin restarted; it was not continued`,
  );
}

/**
 * What is said about a pane that took its session back.
 *
 * The opposite claim from `replayedBanner`, so it shares none of its words: the session on
 * this pane is the one that was there, and not a new one. A notice and never a line in the
 * terminal, because the screen that came back is the program's: its cursor can be anywhere
 * on it, and a line written there replaces what the program thinks it drew.
 *
 * Written for one pane and decided on that pane's own boundary. Several that came back the
 * same way say it in the same words, which `pushNotice` shows once and is true of each.
 *
 * The last sentence is the part that is easy to leave out and dishonest to leave out.
 * Blocks are assembled in *this* process, from a builder that has just been created, so
 * a command that was already running when Tervin restarted has no start marker for the
 * new builder to bracket against and will not be recorded. Without this the pane would
 * silently lose exactly the command a user reattached in order to watch.
 *
 * A shortfall in the replay is the daemon's own sentence, shown as it was written.
 */
export function reattachedNotice(boundary: api.ReplayBoundary): string {
  return (
    t("terminalPane.aPaneWasReattachedIts", { boundary: boundary.alternate_screen ? ` ${t("terminalPane.onTheAlternateScreen")}` : "" }) +
    (boundary.missing ? ` ${t("terminalPane.notEverythingCameBack", { missing: boundary.missing })}` : "") +
    ` ${t("terminalPane.blocksResumeAtItsShells")}`
  );
}

/**
 * Clear the screen for a replay into a terminal that is already showing something.
 *
 * A replay is drawn from the top left of a terminal in its starting state, and this one has
 * the pane's last screen on it and whatever modes its program had set. So: off the
 * alternate screen, every mode a replay may set back to where it starts, and the screen
 * that is there scrolled up into the history rather than drawn over.
 *
 * `lines` go between the two, for a pane that was on the alternate screen: what was said
 * there went with it.
 */
function makeRoomForReplay(rows: number, lines: string): string {
  return (
    "\x1b[?1049l\x1b[!p\x1b[4l\x1b[20l\x1b>\x1b[=0u\x1b[>4m" +
    "\x1b[?1;9;45;66;1000;1002;1003;1004;1005;1006;1015;1016;2004;2026;2031l\x1b[?7h" +
    `\x1b[${rows};1H${lines}${"\r\n".repeat(rows)}`
  );
}

/**
 * The lines under output whose supervisor this window has stopped being able to reach.
 *
 * The third claim about a screen, and it shares wording with neither of the other two on
 * purpose. `replayedBanner` says the processes above are over. `reattachedNotice` says
 * they are running and this window has them. This one says the only thing that was
 * actually observed: the connection ended, so nothing above is being updated any more —
 * and the session behind it may still be running somewhere this window cannot see.
 *
 * That last half is why it does not say "exited" and why the pane does not offer to run
 * the command again as its first answer. A pane that reported an exit here would be
 * inventing a status nobody watched, and someone reading it over a build would start it
 * a second time alongside the one still going.
 *
 * The cursor is hidden with it, through the terminal's own DECTCEM rather than by
 * styling: there is no program at the other end drawing one, and a blinking cursor over
 * a frozen screen is the single strongest thing an interface can say to claim otherwise.
 */
export function supervisorLostBanner(reason: string): string {
  return (
    `\r\n${paneNote(`the connection to this pane's supervisor ended: ${reason}`)}` +
    paneNote(
      "nothing above is updating; the session may still be running where this window cannot see it",
    ) +
    "\x1b[?25l"
  );
}

/**
 * What a tmux control-mode pane says when its stream ends.
 *
 * The same claim shape as {@link supervisorLostBanner} and for the same reason:
 * this window stopped seeing the session, and that is all that happened. The one
 * difference is what the reader can do about it — a tmux session is deliberately
 * still there, so the note says where to attach again rather than offering to look
 * for something this window can name.
 */
export function controlModeEndedBanner(reason: string): string {
  return (
    `\r\n${paneNote(reason)}` +
    paneNote(
      `nothing above is updating. ${STRINGS["tmux.ended"]}`,
    ) +
    "\x1b[?25l"
  );
}

/** The same for a pane on another machine, whose own sentence claims less: it may have restarted. */
export function hostLostBanner(lost: string): string {
  return `\r\n${paneNote(lost)}\x1b[?25l`;
}

/** The character grid a pane has room for right now, or null when it has no terminal. */
export function paneGrid(paneId: string): { cols: number; rows: number } | null {
  const handles = handlesByPane.get(paneId);
  if (!handles) return null;
  const { cols, rows } = handles.held?.room ?? handles.term;
  return { cols, rows };
}

/** What is written above a replay the pane asked for after losing its supervisor. */
export function lookingAgainBanner(): string {
  return `\r\n${paneNote("asking for this session again; anything the supervisor still holds is replayed below")}`;
}

/** What a pane says when the supervisor it asked could not give the session back. */
export function notTakenBackBanner(reason: string): string {
  return `\r\n${paneNote(`this session could not be taken back: ${reason}`)}`;
}

export function selectAllInPane(paneId: string): void {
  handlesByPane.get(paneId)?.term.selectAll();
}

/**
 * One of a pane's terminals by the Block it draws, or the live one for null.
 *
 * The resolution `ContextMenuState.blockId` exists for: the menu holds an id and looks the
 * terminal up when a row is run, so a card that stopped drawing rows while the menu was open
 * resolves to nothing rather than to a terminal that has been disposed.
 *
 * A pane holds one terminal, and a card is decorations over its rows rather than a terminal
 * of its own, so `blockId` is always null and this always answers with the live one. See
 * `terminalUnder`, which is where the id would come from.
 */
export function terminalIn(paneId: string, blockId: string | null): Terminal | null {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return null;
  return blockId ? null : handles.term;
}

/** Select the whole of whichever of a pane's terminals was pointed at. */
function selectAllUnder(paneId: string, blockId: string | null): void {
  terminalIn(paneId, blockId)?.selectAll();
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

  // The finished commands are cards above the grid (spec 049), so the walk goes through
  // them: from the grid's first command up into the newest card, card by card, and from
  // the newest card down into the grid again.
  const cards = [...(columnsByPane.get(paneId)?.querySelectorAll<HTMLElement>(":scope > article") ?? [])];
  const focus = document.activeElement;
  const on = cards.findIndex((card) => card === focus || card.contains(focus));
  if (on >= 0) {
    const next = cards[on + (forward ? 1 : -1)];
    if (next) {
      // Focusing scrolls the card into view.
      next.focus();
    } else if (forward) {
      handles.term.focus();
    } else {
      return { kind: "at-end" };
    }
    return { kind: "moved" };
  }

  const lines = handles.marks.map((m) => m.marker.line);
  const target = nextMarkLine(lines, handles.term.buffer.active.viewportY, forward);
  if (target !== null) {
    handles.term.scrollToLine(target);
    return { kind: "moved" };
  }
  const newest = cards[cards.length - 1];
  if (!forward && newest) {
    newest.focus();
    return { kind: "moved" };
  }

  // Live markers, just none in that direction: the user is at the first or last command
  // and the screen already says so.
  if (lines.some((line) => line >= 0)) return { kind: "at-end" };

  // Either sentence answers this, and the second one is why it is asked at all: a pane
  // whose prompt lost its end mark records Blocks and places none of them, so ⌘↑ finds
  // no marker in a pane whose run list is filling up. "Nothing to jump to" with a list
  // of runs beside it is the silence this whole state exists to break.
  const reason = handles.noBlocksReason ?? handles.unplacedBlocksReason;
  return reason ? { kind: "no-integration", reason } : { kind: "no-marks" };
}

/**
 * Focus the pane's previous or next bookmarked card, counted from the card the keyboard is in or
 * from the grid, which is below them all. False when there is none that way.
 */
export function goToBookmark(paneId: string, forward: boolean): boolean {
  const column = columnsByPane.get(paneId);
  const marked = [...(column?.querySelectorAll<HTMLElement>("article[data-bookmarked]") ?? [])];
  const from = column?.contains(document.activeElement) ? document.activeElement!.closest("article") : null;
  const side = forward ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  const that = from ? marked.filter((card) => from.compareDocumentPosition(card) & side) : forward ? [] : marked;
  const target = forward ? that[0] : that[that.length - 1];
  target?.focus();
  return target !== undefined;
}

/** Whether Tervin would have seen a command start in this pane. */
export type PaneObservability =
  /** A shell is running with Tervin's hook installed: a command start leaves a record. */
  | { kind: "observed" }
  /** A shell is running without it, so a command running there leaves no trace at all. */
  | {
      kind: "unobserved";
      reason: string;
      /** The host it is kept on, where the host process can type one line there (spec 057). */
      keptOn?: string;
    }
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
  // tmux runs it whether or not this window has opened it yet, and closing it ends it there.
  const pane = useWorkspace.getState().panes[paneId];
  if (pane?.tmuxCc?.tmuxId && !pane.supervisorLost) {
    return { kind: "unobserved", reason: pane.noBlocksReason ?? t("tmux.unobserved") };
  }
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed || !handles.backendPaneId) return { kind: "no-shell" };
  if (pane?.tmuxCc?.kept && pane.sshProfile && !pane.supervisorLost) {
    const reason = handles.noBlocksReason ?? t("tmux.unobserved");
    return { kind: "unobserved", reason, keptOn: pane.sshProfile };
  }
  const reason = handles.noBlocksReason ?? farShellReason(handles.backendPaneId);
  return reason
    ? { kind: "unobserved", reason }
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
 * Withdraw a pane's reason for recording Blocks it cannot draw.
 *
 * Called from exactly two places, and neither is a guess: a `133;B` that arrived, which
 * is the one mark that refutes the observation, and a session that ended and took the
 * shell the observation was about with it. Not from a Block forming — a Block forms
 * without a prompt mark, which is the whole point of this state — and not from a
 * `133;A`, which says a prompt started and nothing about the end mark that did not
 * follow the last one.
 */
function withdrawUnplacedBlocks(paneId: string): void {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.unplacedBlocksReason === null) return;
  const reason = handles.unplacedBlocksReason;
  handles.unplacedBlocksReason = null;
  useWorkspace.getState().setPaneUnplacedBlocks(paneId, null);

  // One notice answers for more than one pane — `pushNotice` de-duplicates by text and
  // this sentence names no pane — so it is taken back only once the last pane holding
  // it has stopped. Same rule as `withdrawNoBlocks`, one state along.
  for (const other of handlesByPane.values()) {
    if (!other.disposed && other.unplacedBlocksReason === reason) return;
  }
  useWorkspace.getState().clearNotice(reason);
}

/**
 * What a pane says when its own prompt stops sending one of its marks.
 *
 * Two absences and two sentences, because one sentence covering both would be false for
 * one of them. The existing `noBlocksSentence` says Blocks are not forming, which on a
 * shell that lost only its prompt-end mark is untrue: they are recorded, listed and
 * searchable, and what is gone is where they can be drawn.
 *
 * Both state what Tervin observed in the byte stream and stop there. No program is
 * named in either, and that is not caution — Tervin saw a mark that did not arrive, and
 * it has read nobody's prompt configuration. The causes found so far are a prompt
 * framework rebuilding the prompt string, three stock themes doing it from a hook, and
 * a `DEBUG` trap on macOS's bash that a sourced file cannot replace; naming any of them
 * would be a conclusion about a machine from a gap in a stream.
 */
function missingMarkSentence(missing: api.MissingMark): string {
  return missing === "prompt_end"
    ? t("terminalPane.aCommandStartedInThis")
    : t("terminalPane.aPromptWasDrawnHere");
}

/** What a pane says when it reads prompt marks and believes none of them (#161). */
function unbelievedSentence(state: api.PaneUnbelievedEvent["state"]): string {
  return state === "unsigned"
    ? t("terminalPane.theShellAtThisPrompt")
    : t("terminalPane.thisShellPrintedTheSecret");
}

/** Add what the host accepted to what the parser has still to reach. */
function noteSignedMarks(handles: Handles, marks: string[] = []): void {
  for (const mark of marks) {
    handles.signedMarks.set(mark, (handles.signedMarks.get(mark) ?? 0) + 1);
  }
}

/** Whether the host accepted this mark, which it answers once for each time it did. */
function takeSignedMark(handles: Handles, mark: string): boolean {
  const left = handles.signedMarks.get(mark) ?? 0;
  if (left > 1) handles.signedMarks.set(mark, left - 1);
  else handles.signedMarks.delete(mark);
  return left > 0;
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
    event.target && event.configuredTarget
      ? ` ${t("terminalPane.sshConfigResolvesTo", { target: event.target, configuredTarget: event.configuredTarget })}`
      : "";
  return t("terminalPane.blocksAreNotFormingIn", { command: event.command, resolved });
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
    if (!handles.disposed) seen.add(handles.drawing.renderer);
  }
  return [...seen];
}

/** Whether the pane is showing a full-screen program. */
export function paneUsesAltScreen(paneId: string): boolean {
  const term = handlesByPane.get(paneId)?.term;
  return term ? term.buffer.active.type === "alternate" : false;
}

/**
 * Whether a pane is showing a full-screen program, as a subscription.
 *
 * `paneUsesAltScreen` above answers for one pane at the moment it is asked, which is
 * everything an action handler needs and nothing a rendered sentence can use: the tab
 * strip says whether Tervin is recording, and that sentence has to change when `vim`
 * starts rather than when something else happens to re-render the strip. The set it
 * reads is `lib/altscreen.ts`', which this file publishes into, so the store can ask the
 * same question without importing a component (broadcast's exclusions, spec 051 T036).
 *
 * `null` for "no pane", which is a real answer here rather than a missing one: the tab
 * strip asks about the focused pane and a tab can be between panes.
 *
 * Returns a boolean rather than the set, so `useSyncExternalStore`'s identity comparison
 * is over one primitive. Handing back the `Set` would re-render every reader on every
 * change to any pane, which is the cost this hook exists to avoid.
 */
export function useAltScreen(paneId: string | null): boolean {
  return useSyncExternalStore(
    subscribeAltScreen,
    () => (paneId !== null && isOnAltScreen(paneId)),
    // The server snapshot, which this app never renders — it is required by the hook's
    // signature and returning the same constant keeps it from being a second source of
    // truth that could disagree with the one above.
    () => false,
  );
}

// ------------------------------------------------------ vi-mode scrollback
//
// `lib/scrollback.ts` owns the motions and the reasoning behind them; this half is the
// part that needs a terminal: a cell drawn under the cursor, a selection made through
// xterm's own API, a search run through the addon that already does regex, and the
// keystroke path that has to give every key back the moment the mode ends.
//
// The mode lasts exactly as long as the pane holds the keyboard. Leaving it on behind a
// dialog or in a background tab would mean a window-level handler eating every bare key
// for a pane nobody is looking at — you would switch tabs, type `ls`, and watch nothing
// happen with no mark on screen to explain it. So `TerminalPane`'s focus effect ends the
// mode when `active` goes false or an overlay opens, and `scrollbackKey` answers only
// for a keystroke that resolved in `terminal` context.

// ------------------------------------------------------------------ hint mode
//
// One chord labels every link, path and hash on screen; a letter copies one and Shift with
// it opens it (#565). `lib/hints` finds and labels the targets. The keys arrive at `App`'s
// window listener beside vi-mode's, for the reason given there, and the mode ends with the
// pane's focus as vi-mode does.

interface HintMode {
  targets: HintTarget[];
  typed: string;
  marks: { marker: IMarker; decoration: IDecoration | null }[];
}

/** Turn hint mode on for a pane, or off again; the same answers vi-mode's toggle gives. */
export function toggleHints(paneId: string): ScrollbackOutcome {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) {
    return { kind: "refused", reason: t("terminalPane.thisPaneHasNoTerminal") };
  }
  if (handles.hints) {
    exitHints(paneId);
    return { kind: "left" };
  }
  const term = handles.term;
  const buffer = term.buffer.active;
  if (buffer.type !== "normal") {
    // xterm draws no decoration on the alternate screen, so there would be no labels to read.
    return {
      kind: "refused",
      reason: t("terminalPane.hintModeIsNotAvailable"),
    };
  }
  const rows = Array.from({ length: term.rows }, (_, i) => buffer.viewportY + i).map((row) => ({
    row,
    text: handles.cover.blankedRow(row),
  }));
  const targets = hintTargets([...cardLinesOnScreen(paneId), ...rows]);
  if (targets.length === 0) {
    return { kind: "refused", reason: t("terminalPane.noLinkPathOrHash") };
  }
  const fromCursor = (row: number) => row - (buffer.baseY + buffer.cursorY);
  const marks = targets.flatMap(({ row, match, label, drawn }) => {
    if (drawn) {
      drawn.dataset.hint = label;
      return [];
    }
    const marker = term.registerMarker(fromCursor(row));
    const decoration =
      (marker && term.registerDecoration({ marker, x: match.start, width: label.length })) ?? null;
    decoration?.onRender((element) => paintHint(element, label));
    return marker ? [{ marker, decoration }] : [];
  });
  handles.hints = { targets, typed: "", marks };
  return { kind: "entered" };
}

/**
 * The lines of finished commands' cards that hold a link and are on screen, top to bottom. A card
 * is DOM and not grid rows, so its label is an attribute the stylesheet draws (`[data-hint]`):
 * it scrolls with the link, and is in no text that is selected or copied.
 */
function cardLinesOnScreen(paneId: string): { row: number; text: string; links: HTMLElement[] }[] {
  const column = columnsByPane.get(paneId);
  if (!column) return [];
  const view = column.getBoundingClientRect();
  return [...column.querySelectorAll<HTMLElement>("[data-line]")].flatMap((line) => {
    const box = line.getBoundingClientRect();
    if (box.bottom <= view.top || box.top >= view.bottom) return [];
    // The links of a line with a cover are not what its text on the page would give.
    if (line.querySelector("[data-cover]")) return [];
    const links = [...line.querySelectorAll<HTMLElement>('[role="link"]')];
    return links.length > 0 ? [{ row: -1, text: line.textContent ?? "", links }] : [];
  });
}

function paintHint(element: HTMLElement, label: string): void {
  element.dataset.tervin = "hint";
  element.textContent = label;
  element.style.background = "var(--primary)";
  element.style.color = "var(--primary-foreground)";
  element.style.fontWeight = "700";
  element.style.pointerEvents = "none";
}

function exitHints(paneId: string): void {
  const handles = handlesByPane.get(paneId);
  const mode = handles?.hints;
  if (!handles || !mode) return;
  handles.hints = null;
  for (const { marker, decoration } of mode.marks) {
    decoration?.dispose();
    marker.dispose();
  }
  for (const { drawn } of mode.targets) delete drawn?.dataset.hint;
}

/**
 * Answer a keystroke while hint mode is on, or return false to let it go.
 *
 * Letters type a label and are always taken. Escape leaves. Any other key leaves the mode
 * and goes on to wherever it was going, so ⌘K or Return is never swallowed by a mode the
 * person has stopped looking at.
 */
export function hintKey(paneId: string, event: KeyboardEvent): boolean {
  const handles = handlesByPane.get(paneId);
  const mode = handles?.hints;
  if (!handles || handles.disposed || !mode) return false;
  const context = keyContextFor(event.target as Element | null, useWorkspace.getState());
  if (context !== "terminal" && context !== "approval") {
    return false;
  }
  const letter = /^[a-z]$/i.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey;
  if (!letter) {
    exitHints(paneId);
    return event.key === "Escape";
  }
  const typed = mode.typed + event.key.toLowerCase();
  const found = resolveHint(mode.targets, typed);
  if (found.kind === "partial") {
    mode.typed = typed;
    return true;
  }
  // A label that names nothing starts again rather than ending the mode on a typo.
  mode.typed = "";
  if (found.kind === "none") return true;
  exitHints(paneId);
  const { match } = found.target;
  if (event.shiftKey) {
    void activateLink(match, paneId);
  } else {
    void copyText(match.text).then((wrote) => {
      if (wrote === false) useWorkspace.getState().pushNotice(t("pane.copy.refused"));
    });
  }
  return true;
}

/** What asking for the mode did, and what the user should be told about it. */
export type ScrollbackOutcome =
  | { kind: "entered" }
  | { kind: "left" }
  /** Not available here, in the words the caller should say. */
  | { kind: "refused"; reason: string };

/**
 * Turn vi-mode scrollback on for a pane, or off again.
 *
 * A toggle rather than two actions because the chord is the way out as well as the way
 * in: Escape leaves, and so does the chord that started it. Pressing it twice and
 * getting a mode that silently restarted its cursor would be worse than either.
 *
 * Refused on the alternate screen, with a reason rather than by doing nothing. A
 * full-screen program keeps no scrollback — xterm declines to register a decoration
 * there at all — so there is nothing to move a cursor over, and `vim` has its own.
 */
export function toggleScrollback(paneId: string): ScrollbackOutcome {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) {
    return {
      kind: "refused",
      reason: t("terminalPane.thisPaneHasNoTerminal2"),
    };
  }
  if (handles.scrollback) {
    exitScrollback(paneId);
    return { kind: "left" };
  }

  const term = handles.term;
  const buffer = term.buffer.active;
  if (buffer.type !== "normal") {
    return {
      kind: "refused",
      // The refusal and the fact behind it, and nothing after them. "So there is nothing
      // to move a cursor over" was the same sentence a second time — it is the reasoning
      // in the doc comment above, which is where a reader who wants it should meet it.
      reason:
        t("terminalPane.viModeScrollbackIsNot"),
    };
  }

  // Where the terminal's own cursor is, when that row is on screen — so the mode starts
  // where you were typing. Scrolled up into a build log it starts at the top of what is
  // visible instead, which is what you are reading and what you came here to move
  // through.
  const cursorRow = buffer.baseY + buffer.cursorY;
  const onScreen = cursorRow >= buffer.viewportY && cursorRow < buffer.viewportY + term.rows;
  const start = onScreen
    ? { row: cursorRow, col: buffer.cursorX }
    : { row: buffer.viewportY, col: 0 };

  handles.scrollback = {
    state: enterAt(start.row, start.col),
    cursor: null,
    anchor: null,
    decoration: null,
    searching: false,
    missed: null,
  };
  // Through the same path a motion takes, so the cursor is marked and drawn by the one
  // piece of code that knows how to do it.
  showScrollback(handles, handles.scrollback.state);
  return { kind: "entered" };
}

/**
 * Leave the mode, giving the keyboard and the screen back.
 *
 * Everything the mode drew goes with it: the cursor cell, both markers, the selection it
 * made, and the search addon's match highlights. A decoration left behind would sit on a
 * row of a terminal that is taking input again, which reads as a rendering fault.
 */
function exitScrollback(paneId: string): void {
  const handles = handlesByPane.get(paneId);
  const mode = handles?.scrollback;
  if (!handles || !mode) return;

  handles.scrollback = null;
  // The decoration explicitly as well as its marker. Disposing either removes the cell
  // from the screen — xterm ties a decoration's life to its marker's — and saying both
  // out loud is cheaper than the next reader working out which of the two does it.
  mode.decoration?.dispose();
  mode.cursor?.dispose();
  mode.anchor?.dispose();
  if (!handles.disposed) {
    handles.term.clearSelection();
    // Optional because a mode entered and left without ever searching never attached
    // the addon — there is nothing to have decorated.
    handles.search?.clearDecorations();
  }
  handles.onScrollback?.(null);
}

/** Where the mode's cursor is, or null when the mode is off. */
export function scrollbackCursor(paneId: string): ScrollbackCursor | null {
  const mode = handlesByPane.get(paneId)?.scrollback;
  if (!mode) return null;
  const row = markerRow(mode.cursor);
  return { row: row ?? mode.state.row, col: mode.state.col };
}

/**
 * Answer a keystroke while the mode is on, and say whether it was answered.
 *
 * False for every key this does not claim, which is `ARCHITECTURE.md`'s "Unhandled keys
 * reach the terminal" contract in the one place a new mode is most likely to break it:
 * the caller consumes
 * the event only when this returns true, so a modified chord still resolves through the
 * keymap and everything reaches the terminal the moment the mode is off.
 *
 * The context is derived here rather than passed in. Both callers would otherwise have
 * to agree about which keystrokes belong to a pane, and the answer is one function —
 * the same one the keymap and the hint bar ask. It matters for the composer in
 * particular: the Agents surface can hold the keyboard while a pane in another surface
 * is still the active one, and a mode that swallowed those keys would stop a prompt
 * being typed with no mark anywhere near it.
 */
export function scrollbackKey(paneId: string, event: KeyboardEvent): boolean {
  const handles = handlesByPane.get(paneId);
  const mode = handles?.scrollback;
  if (!handles || handles.disposed || !mode) return false;
  // The pattern field is a text input with focus. While it is open the keys are its,
  // including the letters that are motions everywhere else in the mode.
  if (mode.searching) return false;
  const context = keyContextFor(event.target as Element | null, useWorkspace.getState());
  if (context !== "terminal" && context !== "approval") {
    return false;
  }

  const view = bufferView(handles.term);
  const step = applyScrollback(
    currentScrollbackState(mode),
    {
      key: event.key,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
      shift: event.shiftKey,
    },
    view,
  );

  switch (step.kind) {
    case "unhandled":
      return false;
    // Claimed and idle: see `lib/scrollback.ts` on why a key the mode does not use must
    // not become input to whatever is sitting at the prompt.
    case "inert":
      return true;
    case "exit":
      exitScrollback(paneId);
      return true;
    case "move":
      showScrollback(handles, step.state);
      return true;
    case "search":
      // The pattern field is opening: fetch the search addon now, while the pattern is
      // still being typed, so `Enter` runs against a module that has already arrived.
      void loadSearchAddon();
      mode.searching = true;
      mode.missed = null;
      showScrollback(handles, step.state);
      return true;
    case "find":
      // `n` with nothing to repeat opens the field instead of doing nothing. Null is a
      // different state from a pattern that matched nothing — no search has been made —
      // and the answer to it is the question the key was asking to repeat.
      if (step.state.query === null) {
        void loadSearchAddon();
        mode.missed = null;
        mode.searching = true;
        showScrollback(handles, step.state);
        return true;
      }
      findInScrollback(paneId, step.state, step.state.query, step.forward);
      return true;
    case "copy": {
      // Read before the state is applied: clearing the anchor clears the selection with
      // it, and the terminal is the authority on what its own selection says.
      const text =
        step.source === "selection"
          ? handles.term.getSelection()
          : view.line(step.state.row);
      // One row can hold half of a wrapped value, which its text alone would not show.
      const covered =
        step.source === "selection"
          ? handles.cover.isSelected()
          : handles.cover.blankedRow(step.state.row) !== text;
      showScrollback(handles, step.state);
      // The same two calls the context menu and copy-on-select make, in the same order.
      // A yank is a copy out of a pane, so it belongs in the list on the same terms as
      // one made with the mouse — the picker's empty state offers "what you copy or paste
      // inside Tervin", and a route that skipped this would be a copy that never appears.
      // A rejected clipboard permission is not worth a dialog over a yank, and that
      // argument is unchanged. `copyText` is used for the other half of it: the
      // async API is refused often enough in this WebView that "best effort" was
      // frequently no effort, and the synchronous route usually succeeds where it fails.
      // Staying quiet about a refusal is a decision; not trying the second way was not.
      if (text) void copyText(text, covered);
      return true;
    }
  }
}

/** A marker's row, or null once its line has been trimmed out of scrollback. */
function markerRow(marker: IMarker | null): number | null {
  if (!marker || marker.isDisposed) return null;
  return marker.line >= 0 ? marker.line : null;
}

/** The state with both rows read back off the markers that have been following them. */
function currentScrollbackState(mode: ScrollbackMode): ScrollbackState {
  const row = markerRow(mode.cursor);
  return reanchor(mode.state, row ?? mode.state.row, markerRow(mode.anchor));
}

/** What `lib/scrollback.ts` needs to know about a live buffer. */
function bufferView(term: Terminal): BufferView {
  const buffer = term.buffer.active;
  return {
    // Always zero: xterm trims from the front and renumbers, so row 0 is the oldest
    // line still held rather than the oldest line the session ever produced.
    top: 0,
    bottom: Math.max(0, buffer.length - 1),
    cols: term.cols,
    // Trailing blanks removed, which is what puts `$` on the last character of the line
    // rather than in the padding at the right-hand edge of the grid.
    line: (row) => buffer.getLine(row)?.translateToString(true) ?? "",
  };
}

/**
 * Put a state on screen: the cursor cell, the selection, the viewport, and the strip.
 *
 * The decoration and its marker are disposed and registered again on every move rather
 * than being moved. xterm has no way to move a marker — its whole purpose is to stay
 * with the line it was made on — so a cursor that travels is a new marker each time, and
 * the old one has to go or it pins a row in scrollback for nothing.
 */
function showScrollback(handles: Handles, state: ScrollbackState): void {
  const mode = handles.scrollback;
  if (!mode || handles.disposed) return;
  const term = handles.term;
  mode.state = state;

  // The viewport follows the cursor, because a cursor drawn on a row that is not on
  // screen is a mode that appears to have stopped responding.
  const buffer = term.buffer.active;
  if (state.row < buffer.viewportY) term.scrollToLine(state.row);
  else if (state.row > buffer.viewportY + term.rows - 1) {
    term.scrollToLine(state.row - term.rows + 1);
  }

  mode.decoration?.dispose();
  mode.decoration = null;
  mode.cursor?.dispose();
  // `registerMarker` counts from the terminal's own cursor rather than from the top of
  // the buffer, so the offset is the distance between the two.
  const fromCursor = (row: number) => row - (buffer.baseY + buffer.cursorY);
  mode.cursor = term.registerMarker(fromCursor(state.row)) ?? null;
  if (mode.cursor) {
    mode.decoration =
      term.registerDecoration({ marker: mode.cursor, x: state.col, width: 1 }) ?? null;
    mode.decoration?.onRender(paintScrollbackCursor);
  }

  if (!state.anchor) {
    mode.anchor?.dispose();
    mode.anchor = null;
  } else if (markerRow(mode.anchor) !== state.anchor.row) {
    // Only when the anchor is somewhere new — which is `v`, and nothing else. Registering
    // a second marker on the same row every time the cursor moved would leave one per
    // keystroke pinned to a line nobody is reading.
    mode.anchor?.dispose();
    mode.anchor = term.registerMarker(fromCursor(state.anchor.row)) ?? null;
  }

  const span = selectionSpan(state, term.cols);
  if (!span) term.clearSelection();
  else if (span.kind === "lines") term.selectLines(span.from, span.to);
  else term.select(span.col, span.row, span.length);

  handles.onScrollback?.({
    label: describeScrollback(state, bufferView(term)),
    searching: mode.searching,
    missed: mode.missed,
  });
}

/**
 * The cell under the vi cursor.
 *
 * An outline rather than a filled block, so the character underneath stays readable —
 * this cursor sits over output that is being read, which is the whole point of it, and
 * a solid block would hide the one character the eye is on. Styled in `onRender` with
 * the interface's own tokens rather than through the decoration's `backgroundColor`
 * option, which takes only a literal `#RRGGBB` and would have to be re-derived from the
 * theme on every change.
 *
 * The well's accent, not the page's: this is drawn over cells, on the well, and the
 * page's accent may not read against it — which is the same argument `searchPane`
 * makes for handing xterm the brand constants rather than the theme's colours.
 */
function paintScrollbackCursor(element: HTMLElement): void {
  element.dataset.tervin = "scrollback-cursor";
  element.style.boxSizing = "border-box";
  element.style.border = "1px solid var(--primary)";
  element.style.background = "color-mix(in srgb, var(--primary) 25%, transparent)";
  // A mark over output, not a control: clicks belong to the terminal underneath.
  element.style.pointerEvents = "none";
}

/**
 * True while a search is moving the terminal's selection about.
 *
 * Neither end of that is a selection the user made: the one-cell anchor below says where
 * to start looking, and the one the addon leaves behind is the match. With copy-on-select
 * on, both would reach the clipboard and the paste-history list — a stray character and a
 * search hit for every press of `n` — so the recorder skips them and records what
 * `showScrollback` sets afterwards, which is the selection the mode actually describes.
 */
let searchDrivesSelection = false;

/**
 * Run a pattern through the search addon and put the cursor on what it found.
 *
 * `SearchAddon` is why the spec chose `/` here rather than a scan of its own: it already
 * does regex, case sensitivity and whole-word over the buffer, and it lights every match
 * with its own decorations. Regex on, because `/` in vi is a regex and a user typing
 * `error:.*ref` should get what they asked for.
 *
 * The addon selects the match it lands on. That selection is replaced by whatever the vi
 * state describes — usually nothing — so `y` copies what the mode says is selected
 * rather than a match the mode has no record of. The match stays visible: the addon's
 * highlight is a decoration, not the selection.
 *
 * **Which is why the search starts from a selection this puts there.** `SearchAddon` has
 * no option for a starting point: `_findNextAndSelect` reads `getSelectionPosition()` and
 * falls back to row 0, column 0 when there is none. `showScrollback` clears the selection
 * on every move the vi state does not describe one for — which is every search outside
 * visual mode — so `n` restarted at the top of the buffer and returned the first match
 * for ever, and `N` restarted at the bottom and returned the last. A one-cell selection
 * on the vi cursor is the starting point the mode already means: `findNext` resumes from
 * its end, the cell after the cursor, and `findPrevious` from its start.
 */
function findInScrollback(
  paneId: string,
  state: ScrollbackState,
  query: string,
  forward: boolean,
): void {
  const handles = handlesByPane.get(paneId);
  const mode = handles?.scrollback;
  if (!handles || !mode) return;

  const term = handles.term;
  searchDrivesSelection = true;
  let found: boolean;
  try {
    // Clamped, because a cursor resting past the last column has no cell to select and
    // `getSelectionPosition` would answer nothing — which is the state this is here to
    // avoid.
    term.select(Math.min(Math.max(state.col, 0), Math.max(0, term.cols - 1)), state.row, 1);
    found = searchInPane(paneId, query, forward, { regex: true });
  } finally {
    searchDrivesSelection = false;
  }
  if (!found) {
    mode.missed = query;
    showScrollback(handles, withQuery(state, query));
    return;
  }

  mode.missed = null;
  const at = handles.term.getSelectionPosition();
  const view = bufferView(handles.term);
  const moved = at
    ? placeAt(withQuery(state, query), at.start.y, at.start.x, view)
    : withQuery(state, query);
  showScrollback(handles, moved);
}

/**
 * Run what was typed into the pattern field.
 *
 * The field closes on a match and stays open on a miss, which is the difference between
 * "here is what you asked for" and "that is still the thing you are working on". A field
 * that closed either way would leave the user retyping a pattern to find out it was the
 * pattern rather than the buffer that was wrong.
 */
function runScrollbackPattern(paneId: string, query: string): void {
  const handles = handlesByPane.get(paneId);
  const mode = handles?.scrollback;
  if (!handles || !mode) return;
  if (!query) {
    closeScrollbackPattern(paneId);
    return;
  }

  // The search addon's module is normally here long before Enter — `/` starts the
  // fetch and a pattern takes longer to type than the fetch takes to land — but
  // "normally" is not the contract. If Enter wins that race, the search waits for the
  // module instead of reporting a miss it never looked for: the pattern was consented
  // to by Enter, and the field is still open, so applying it a few milliseconds later
  // answers the same question. The mode being left meanwhile makes the answer stale,
  // so it is dropped rather than applied to a mode that is gone.
  if (!searchAddonCtor) {
    void loadSearchAddon().then(() => {
      // One retry per Enter, and only if the module actually arrived: a fetch that
      // failed leaves the field open for the next Enter to ask again, rather than
      // this press looping against a broken fetch.
      if (searchAddonCtor && handles.scrollback === mode && mode.searching) {
        runScrollbackPattern(paneId, query);
      }
    });
    return;
  }

  findInScrollback(paneId, currentScrollbackState(mode), query, true);
  if (mode.missed !== null) return;
  mode.searching = false;
  showScrollback(handles, mode.state);
}

/** Put the pattern field away, leaving the mode itself on. */
function closeScrollbackPattern(paneId: string): void {
  const handles = handlesByPane.get(paneId);
  const mode = handles?.scrollback;
  if (!handles || !mode) return;
  mode.searching = false;
  mode.missed = null;
  showScrollback(handles, mode.state);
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
function expandAtPointer(
  term: Terminal | null | undefined,
  clientX: number,
  clientY: number,
): PointerSpan | null {
  const cell = pointerCell(term, clientX, clientY);
  if (!term || !cell) return null;
  const { row, column } = cell;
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

/** The buffer row and column under a point, or null for a pane with no measured geometry. */
function pointerCell(
  term: Terminal | null | undefined,
  clientX: number,
  clientY: number,
): { row: number; column: number } | null {
  const screen = term?.element?.querySelector(".xterm-screen");
  if (!term || !screen) return null;

  const rect = screen.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const cellWidth = rect.width / term.cols;
  const cellHeight = rect.height / term.rows;

  const column = clamp(Math.floor((clientX - rect.left) / cellWidth), 0, term.cols - 1);
  const screenRow = clamp(Math.floor((clientY - rect.top) / cellHeight), 0, term.rows - 1);
  return { row: term.buffer.active.viewportY + screenRow, column };
}

/**
 * The arrow keys that take the shell's cursor to the clicked cell of the line at its prompt,
 * or null when the click is not on that line (#573).
 *
 * Only where `currentLine` would answer: a prompt the shell marked with `133;B`, on the
 * normal buffer, with the cursor still on that row, and no `133;C` since, because once a
 * command is running the keys would go to it rather than to the line editor. A program that
 * asked for the mouse owns the click. Arrows rather than a position, because a line editor
 * has no "go to column": it is one key per character, which is what Ghostty sends too, and a
 * wide character is one key and two cells. The target stops at the end of the typed text,
 * so a click in the blank space after it goes to the end of the line and no further.
 */
function promptMoveKeys(
  term: Terminal,
  prompt: { marker: IMarker; col: number } | null,
  commandOpen: boolean,
  clientX: number,
  clientY: number,
): string | null {
  if (!prompt || prompt.marker.isDisposed || commandOpen) return null;
  if (term.modes.mouseTrackingMode !== "none") return null;
  const buffer = term.buffer.active;
  if (buffer.type !== "normal") return null;
  const row = buffer.baseY + buffer.cursorY;
  if (row !== prompt.marker.line) return null;
  const cell = pointerCell(term, clientX, clientY);
  const line = buffer.getLine(row);
  if (!cell || cell.row !== row || !line) return null;

  let end = buffer.cursorX;
  for (let x = line.length - 1; x >= buffer.cursorX; x--) {
    const chars = line.getCell(x)?.getChars() ?? "";
    if (chars !== "" && chars !== " ") {
      end = x + 1;
      break;
    }
  }
  const target = clamp(cell.column, prompt.col, end);
  const left = target < buffer.cursorX;
  const [from, to] = left ? [target, buffer.cursorX] : [buffer.cursorX, target];
  let count = 0;
  // The second cell of a wide character has width 0 and is not a key of its own.
  for (let x = from; x < to; x++) if (line.getCell(x)?.getWidth() !== 0) count++;
  if (count === 0) return null;
  // The encoding xterm sends for a pressed arrow, so the shell reads exactly that key.
  const key = (term.modes.applicationCursorKeysMode ? "\x1bO" : "\x1b[") + (left ? "D" : "C");
  return key.repeat(count);
}

/**
 * The commands each project has run, in the history's frecency order, as last read (#567).
 *
 * Keyed by the project name a Block is recorded under, which is the last component of the
 * project root, as History's "this project only" filter reads it. One read per prompt is
 * enough: history changes only when a command finishes, and a prompt follows that.
 */
const suggestionHistory = new Map<string, readonly string[]>();
const suggestionReads = new Set<string>();

/** The project the workspace is in, as a Block names it, or null outside one. */
function suggestionProject(): string | null {
  const root = useWorkspace.getState().environment?.project_root ?? "";
  return root.split("/").filter(Boolean).pop() ?? null;
}

/** Read this project's history for suggestions, if they are on. `again` re-reads it. */
function loadSuggestionHistory(again: boolean): void {
  if (!useWorkspace.getState().appearance.inlineSuggestions) return;
  if (again || ignoredSuggestions() === null) loadIgnoredSuggestions();
  const project = suggestionProject();
  if (!project || suggestionReads.has(project)) return;
  if (!again && suggestionHistory.has(project)) return;
  suggestionReads.add(project);
  // 200 is the most `command_history` returns, and more than a prefix match needs.
  api
    .commandHistory("", project, 200)
    .then((hits) => suggestionHistory.set(project, hits.map((hit) => hit.command)))
    // A history that cannot be read suggests nothing, which is what the pane shows.
    .catch(() => {})
    .finally(() => suggestionReads.delete(project));
}

/**
 * Whether the pane's shell is reading a line at the prompt it last drew.
 *
 * Both halves, because PowerShell reports a command's start only as it ends: between the Return
 * and that, `markedCommandOpen` is false and the row can hold whatever the program wrote there.
 */
function atItsPrompt(handles: Handles | undefined): handles is Handles {
  return !!handles && !handles.disposed && !handles.markedCommandOpen && !!handles.prompt && !handles.prompt.entered && !handles.prompt.far;
}

/**
 * The line a suggestion may be drawn after, or null where none may.
 *
 * Only in the focused pane, at a prompt `currentLine` can read, with no command running,
 * scrolled to the bottom, and with nothing after the cursor: text there is the shell's own,
 * whether the tail of the line or its own autosuggestion, and drawing over it would hide it.
 */
function suggestibleLine(paneId: string, handles: Handles, term: Terminal): string | null {
  if (!useWorkspace.getState().appearance.inlineSuggestions) return null;
  return afterCursor(term) === "" ? focusedLine(paneId, handles, term) : null;
}

/** The line at the focused pane's prompt, with no command running and scrolled to the bottom. */
function focusedLine(paneId: string, handles: Handles, term: Terminal): string | null {
  if (!atItsPrompt(handles)) return null;
  if (!term.textarea || document.activeElement !== term.textarea) return null;
  const buffer = term.buffer.active;
  return buffer.viewportY === buffer.baseY ? currentLine(paneId) || null : null;
}

/** What is on the cursor's row from the cursor on. */
function afterCursor(term: Terminal): string {
  const buffer = term.buffer.active;
  return buffer.getLine(buffer.baseY + buffer.cursorY)?.translateToString(true, buffer.cursorX) ?? "";
}

/**
 * Whether nothing but a right prompt is after the cursor. Text at the right edge with a gap
 * before it is taken for one: zsh leaves the last column empty after it, unless told not to.
 */
function atLineEnd(term: Terminal): boolean {
  const after = afterCursor(term);
  return (
    after === "" ||
    (after.startsWith("  ") && term.buffer.active.cursorX + after.length >= term.cols - 1)
  );
}

/**
 * The line at the prompt where the shell may be asked about it without ⌘E (#993), or null
 * wherever that is not certain, and then every key is the shell's.
 *
 * Not where the shell drew something below its prompt: that is a listing or a picker of its own,
 * which Tab and the arrows then belong to. Not in a pane opened on another program than the login
 * shell, which is the one that would answer. Not under a broadcast, where a key is for every pane.
 */
function promptLine(paneId: string, when: Appearance["completions"]): PromptLine | null {
  const state = useWorkspace.getState();
  if (state.appearance.completions !== when) return null;
  const handles = handlesByPane.get(paneId);
  const pane = state.panes[paneId];
  if (!pane || !handles?.prompt || !writableBackendId(handles) || handles.takingBack) return null;
  if (pane.remote || pane.tmuxCc || pane.secureInput) return null;
  if (state.environment?.completion || state.broadcast?.paneIds.includes(paneId)) return null;
  const name = (program?: string | null) => program?.split("/").pop();
  if (pane.program && name(pane.program) !== name(state.environment?.shell)) return null;
  if (overlayOpen(state) || paneHoldsApproval(state, paneId)) return null;
  const { term } = handles;
  const line = focusedLine(paneId, handles, term);
  if (!line?.trim() || QUOTED.test(line) || !atLineEnd(term)) return null;
  const buffer = term.buffer.active;
  for (let y = buffer.cursorY + 1; y < term.rows; y++) {
    if (buffer.getLine(buffer.baseY + y)?.translateToString(true)) return null;
  }
  return { line, cwd: pane.cwd ?? null, prompt: handles.prompt, alias: aliasAt(paneId, line) };
}

/**
 * The alias at the start of `line` in this pane and what it stands for (#1008), or null. Not in a
 * pane whose prompt is another machine's, nor under a broadcast, where a key is for every pane.
 */
export function aliasAt(paneId: string, line: string): ReturnType<typeof aliasOffer> {
  const state = useWorkspace.getState();
  const handles = handlesByPane.get(paneId);
  const pane = state.panes[paneId];
  if (!pane || pane.remote || pane.tmuxCc || pane.secureInput) return null;
  if (state.broadcast?.paneIds.includes(paneId)) return null;
  if (!atItsPrompt(handles) || handles.takingBack || currentLine(paneId) !== line) return null;
  // With the cursor in the first word, the line up to it ends in part of that word.
  if (!/\S\s/.test(line) && /^\S/.test(afterCursor(handles.term))) return null;
  return aliasOffer(line, handles.aliases);
}

/** What this pane's shell last said its aliases are. */
export const paneAliases = (paneId: string): Aliases => handlesByPane.get(paneId)?.aliases ?? NO_ALIASES;

/** Whether a shell that says where its prompt is reads a line there, so that what is typed is that line. */
export function paneAtItsPrompt(paneId: string): boolean {
  const handles = handlesByPane.get(paneId);
  if (!handles?.prompt || handles.disposed || handles.takingBack || handles.markedCommandOpen) return false;
  // At a set-up shell on another machine too: nothing is read there, and typing is as sure.
  return !handles.prompt.entered && handles.term.buffer.active.type === "normal";
}

/**
 * Have the shell put the alias's text in its place, with no Return. False where what was shown is not
 * what the line starts with any more. The shell looks once more, and says so where it is another now.
 */
export function expandAlias(paneId: string, line: string, shown: { name: string; expansion: string }): boolean {
  const now = aliasAt(paneId, line);
  if (now?.name !== shown.name || now.expansion !== shown.expansion) return false;
  const handles = handlesByPane.get(paneId)!;
  handles.expandedAt = handles.prompt;
  return submitToPane(paneId, EXPAND_KEY);
}

/**
 * Ask what completes the line a Tab was pressed at, or null where it is the shell's to answer.
 *
 * As a question nobody pressed ⌘E for: no network and no `--help`, whatever Settings says. The
 * shell the Tab goes on to is the one that may do more. The menu opens on two answers or more,
 * and only when each of them can be typed as it stands, so that none is left out of it.
 */
function askForTab(paneId: string): Promise<() => boolean> | null {
  const asked = promptLine(paneId, "tab");
  if (!asked) return null;
  return api.shellComplete(asked.line, asked.cwd, true).then((answer) => () => {
    const now = promptLine(paneId, "tab");
    if (now?.line !== asked.line || now.prompt !== asked.prompt) return false;
    const { rows } = typeable(asked.line, answer.candidates);
    if (rows.length < 2 || rows.length !== answer.candidates.length) return false;
    useWorkspace
      .getState()
      .setCompletionMenu({ paneId, line: asked.line, cwd: asked.cwd, answer });
    return true;
  });
}

/**
 * The line for a menu ⌘E opens. It stands in for a Tab still waiting for its own. Not in a tmux
 * pane, for the reason Tab is not answered there.
 */
export function lineToComplete(paneId: string): string | null {
  if (useWorkspace.getState().panes[paneId]?.tmuxCc) return null;
  const handles = handlesByPane.get(paneId);
  handles?.tab.drop();
  return handles?.field.takes ? handles.field.line : currentLine(paneId);
}

/** Give the pane's shell a Tab, for the second press with Tab's menu open. */
export function giveTab(paneId: string): void {
  handlesByPane.get(paneId)?.tab.give();
}

/**
 * Whether a shell may be asked about this pane's line without a key press (#972).
 *
 * The one that answers is started on this Mac, so not for a pane that reaches past it. A shell
 * inside this one is a command still running, which `suggestibleLine` refuses.
 */
function mayAskShell(paneId: string): boolean {
  const { appearance, panes } = useWorkspace.getState();
  const pane = panes[paneId];
  return appearance.shellSuggestions && !!pane && !pane.remote && !pane.tmuxCc;
}

/** Whether typed letters may be drawn before they are answered: only with the shell elsewhere (#1009). */
function guessesWanted(paneId: string): boolean {
  const { appearance, panes } = useWorkspace.getState();
  const pane = panes[paneId];
  const handles = handlesByPane.get(paneId);
  if (!appearance.guessTyping || !pane || pane.secureInput || !handles || handles.takingBack) return false;
  return !!pane.remote || shellIsOnHost(handles.backendPaneId);
}

/** The suggestion to draw after the cursor, and the line it was made for, or null. */
function suggestionFor(paneId: string, handles: Handles, term: Terminal): Handles["suggestion"] {
  const line = suggestibleLine(paneId, handles, term);
  if (line === null) return null;
  loadSuggestionHistory(false);
  const ignored = ignoredSuggestions();
  if (ignored === null) return null;
  const project = suggestionProject();
  const recorded = inlineSuggestion(line, (project && suggestionHistory.get(project)) || [], ignored);
  if (recorded !== null) return { line, rest: recorded };
  if (!mayAskShell(paneId)) return null;
  const { cursorY } = term.buffer.active;
  const rest = shellSuggestion(
    {
      line,
      cwd: useWorkspace.getState().panes[paneId]?.cwd ?? null,
      // A new prompt is a new question, in this pane or another.
      prompt: handles.prompt!,
      wanted: () => suggestibleLine(paneId, handles, term) === line && mayAskShell(paneId),
      // Drawn by the render this asks for, like every other suggestion.
      ready: () => !handles.disposed && term.refresh(cursorY, cursorY),
    },
    ignored,
  );
  return rest === null ? null : { line, rest };
}

/**
 * Take the drawn suggestion off the screen and give it back, or null where none is drawn after
 * the line as it stands: the last render can be older than a Return or a key.
 */
function liftSuggestion(paneId: string): Handles["suggestion"] {
  const handles = handlesByPane.get(paneId);
  const drawn = handles?.suggestion;
  if (!drawn || !atItsPrompt(handles) || currentLine(paneId) !== drawn.line) return null;
  handles.suggestion = null;
  handles.term.element?.querySelector("[data-inline-suggestion]")?.remove();
  return drawn;
}

/**
 * Whether the pane is at a prompt with nothing typed at it.
 *
 * `currentLine` reads as far as the cursor, which ⌃A puts before the line. What is after it is
 * read too, and only text at the right edge with a gap before it is let pass, as a right prompt.
 */
function atEmptyPrompt(paneId: string): boolean {
  const handles = handlesByPane.get(paneId);
  if (!atItsPrompt(handles) || currentLine(paneId) !== "") return false;
  const { term } = handles;
  const buffer = term.buffer.active;
  const row = buffer.baseY + buffer.cursorY;
  return !buffer.getLine(row + 1)?.isWrapped && atLineEnd(term);
}

/**
 * Put a whole line at a prompt with nothing on it, and give the pane the keyboard (#973).
 *
 * Only an empty one: joined to what is there it would be a line nobody was shown, and typed at
 * a running program it would be that program's input.
 */
function fillEmptyPrompt(paneId: string, line: string): void {
  const field = handlesByPane.get(paneId)?.field;
  const writing = field?.takes && field.read().text !== "";
  if (!atEmptyPrompt(paneId) || writing) {
    useWorkspace.getState().pushNotice(t("card.correction.busy"));
    return;
  }
  typeAtPrompt(paneId, line);
  if (field?.takes) field.enter();
  else handlesByPane.get(paneId)?.term.focus();
}

/** Type `text` with no Return, and say so where it could not be. */
function typeAtPrompt(paneId: string, text: string): void {
  const wrote = writeToPane(paneId, text);
  if (wrote === "written") return;
  useWorkspace.getState().pushNotice(paneWriteRefusal(wrote, t("app.notice.noShellForText")));
}

/** Type the next word of the drawn suggestion (#972). False where none is drawn. */
export function takeSuggestedWord(paneId: string): boolean {
  const drawn = liftSuggestion(paneId);
  if (!drawn) return false;
  typeAtPrompt(paneId, nextWord(drawn.rest));
  return true;
}

/** Never draw this command as a suggestion again (#972). False where none is drawn. */
export function ignoreSuggested(paneId: string): boolean {
  const drawn = liftSuggestion(paneId);
  if (!drawn) return false;
  void setSuggestionIgnored(drawn.line + drawn.rest, true);
  // Nothing is typed, so no echo brings the render that draws the next one.
  handlesByPane.get(paneId)?.term.refresh(0, 0);
  return true;
}

/** What `terminal/promptcolours` asks about this pane before it draws on the typed line (#971). */
function promptContext(paneId: string): PromptContext {
  const { appearance, environment, panes } = useWorkspace.getState();
  const pane = panes[paneId];
  const handles = handlesByPane.get(paneId);
  return {
    open:
      appearance.commandColours &&
      handles !== undefined &&
      !handles.markedCommandOpen &&
      !handles.takingBack &&
      !pane?.secureInput,
    prompt: handles?.prompt?.far ? null : (handles?.prompt ?? null),
    cwd: pane?.cwd ?? null,
    aliases: environment?.aliases ?? null,
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/** Put a widened span on screen as the selection of the terminal it was taken from. */
function selectSpan(term: Terminal | null | undefined, span: PointerSpan): void {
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

/**
 * One of a pane's terminals, and which one.
 *
 * A pane is one terminal, so every pointer-driven feature in this file could take a pane id
 * and reach for `handles.term`, and every one of them did, until the deleted prototype made
 * a pane a column of card terminals over the live shell. The difference was not cosmetic
 * there: a right-click inside a card read the *live* terminal's selection and expanded at a
 * `clientY` that `expandAtPointer` clamps onto the live grid, so the menu answered about the
 * live viewport's row 0 and "Select word" lit a selection there. Answering for the wrong row
 * is worse than not answering, so what is under the pointer is resolved first. Kept for that
 * reason rather than because a pane has a second terminal today; it has not since
 * 2026-09-13, and nothing reaches the card arm.
 */
interface PaneTerminal {
  /** The finished Block the pointer was inside, or null for the live shell. */
  blockId: string | null;
  /** The terminal itself, or null for a card that has no rows on screen. */
  term: Terminal | null;
  /**
   * Why there is no terminal here, or null.
   *
   * The menu carries this onto the row it dims, because a dim control with no reason is the
   * thing the design rejects by name.
   */
  absent: string | null;
}

/**
 * Which of a pane's terminals an event landed in.
 *
 * From the event's own target rather than from a hit test over rectangles, and that is the
 * deliberate half: a column of cards would be ordinary DOM, so the element the browser
 * dispatched to already knows which card it is in, and `getBoundingClientRect` is a second
 * answer that can disagree with it while a scroll is in flight.
 *
 * Nothing in the pane writes `data-block-id` today, because a card is decorations over the
 * live terminal's own rows, so this resolves to the live shell for every press.
 */
function terminalUnder(paneId: string, target: EventTarget | null): PaneTerminal | null {
  const handles = handlesByPane.get(paneId);
  if (!handles || handles.disposed) return null;
  const node = target instanceof Element ? target : null;
  const card = node?.closest<HTMLElement>("[data-block-id]") ?? null;
  const blockId = card?.dataset.blockId ?? null;
  if (!blockId) return { blockId: null, term: handles.term, absent: null };
  return { blockId, term: null, absent: t("terminalPane.theseRowsWereNotCaptured") };
}

// ------------------------------------------------------------------ component

interface ContextMenuState {
  x: number;
  y: number;
  selection: string;
  /** The selection touches a covered value (#981), which its text alone may not show. */
  covered: boolean;
  /** The selection holds a line a program broke at the edge, so it can be copied whole. */
  joinable: boolean;
  link: LinkMatch | null;
  /**
   * The finished Block the press landed in, or null for the live shell.
   *
   * An id rather than the terminal, so nothing holds a `Terminal` in React state: the menu
   * outlives a frame and a card can be re-anchored or disposed while it is open, and an id
   * resolves to whatever is there when a row is actually run.
   */
  blockId: string | null;
  /**
   * Why this menu can act on no rows, or null.
   *
   * Set only for a card with nothing drawn under its header, which is a Block whose rows
   * were never captured. It is drawn on the row it dims, because a dim control with no
   * reason is what the design rejects by name.
   */
  absent: string | null;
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
  /** Where in the file, when it is the chosen editor that would open it. */
  at?: { line: number | null; column: number | null };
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

export function TerminalPane({ paneId, active, shown = true, onFocus, onAsking }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  // The bordered element, which is the terminal's container rather than xterm's own
  // host: marking the host would put the line inside the padding, across the output.
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const appearance = useWorkspace((s) => s.appearance);
  const picture = useTerminalPicture(appearance.terminalImage);
  const pictureRef = useRef<HTMLDivElement | null>(null);
  // What this pane is drawn with, which is not always what the picker says twice over:
  // with "follow the system" on, the theme is whichever half the system is on, and a
  // pane opened from a terminal profile can override the theme and the font on top of
  // that. Subscribed field by field — three primitives — so zustand's identity
  // comparison is the right one and this re-renders only when one of them moves.
  const paletteId = useWorkspace(
    (s) => paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]).paletteId,
  );
  // The theme, which is workspace-wide rather than per-pane and is subscribed to here
  // anyway: the terminal's background and selection come out of it, and both are xterm
  // options rather than CSS, so this pane has to be told when it moves.
  const dark = useWorkspace(
    (s) => paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]).dark,
  );
  const fontFamily = useWorkspace(
    (s) => paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]).fontFamily,
  );
  const fontSize = useWorkspace(
    (s) => paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]).fontSize,
  );
  // The registry `paletteId` is resolved *against*, subscribed to for its identity
  // rather than for anything read out of it. Saving an edit in the palette editor leaves
  // the id exactly where it was and changes what that id resolves to, so a pane keyed on
  // the id alone keeps the old sixteen colours for ever. Replaced wholesale by
  // `registerCustomPalettes`, never mutated, so identity is the right comparison — and it
  // moves on a save, a delete and the startup load, none of which is a per-frame event.
  const paletteRegistry = useWorkspace((s) => s.customPalettes);
  const ground = usePaneGround(paneId);
  const extensionPalettes = useWorkspace((s) => s.extensionPalettes);
  const cwd = useWorkspace((s) => s.panes[paneId]?.cwd);
  const threadId = useWorkspace((s) => s.panes[paneId]?.threadId ?? null);
  const program = useWorkspace((s) => s.panes[paneId]?.program ?? null);
  const paneArgs = useWorkspace((s) => s.panes[paneId]?.args);
  const paneEnv = useWorkspace((s) => s.panes[paneId]?.env);
  const heldCommand = useWorkspace((s) => s.panes[paneId]?.heldCommand);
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
  const supervisorLost = useWorkspace((s) => s.panes[paneId]?.supervisorLost ?? null);
  // Whether this pane is one tmux pane of a control-mode attach, which changes what
  // losing the stream *offers* — the session is deliberately still there under tmux,
  // so the strip points at Connections instead of offering to look for a session
  // this window can name.
  const isTmuxCc = useWorkspace((s) => Boolean(s.panes[paneId]?.tmuxCc));
  // The machine that tmux is on, where it is not this one.
  const tmuxHost = useWorkspace((s) => {
    const pane = s.panes[paneId];
    return pane?.tmuxCc && pane.remote ? (pane.sshProfile ?? null) : null;
  });
  // What starting a session again on the other host would run, or null where it is gone.
  const reaching = hostCommand({ program: program ?? undefined, args: paneArgs, heldCommand });
  const reachesHost = reaching && [reaching.program, ...reaching.args].join(" ");
  // Whether a program has claimed the grid in this pane, from the terminal rather than
  // from the store: xterm's buffer type is the fact, and `publishAltScreen` is what
  // makes it something React can subscribe to.
  const altScreen = useAltScreen(paneId);
  /**
   * The command this pane is running, or null when Tervin does not know of one.
   *
   * Null is the common answer and an honest one rather than a gap: a Block is formed
   * from the shell's prompt marks, so a pane whose far side has no hook — and a program
   * started before the hook was installed — has nothing here. The strip that reads it
   * says less in that case instead of naming a program it did not observe. **It is never
   * a guess at what is drawing the alternate screen**: `vim` opened from inside `less`
   * is not the command the Block recorded, and the two are told apart by saying only
   * what the record holds.
   *
   * The oldest, which for one pane is the only one — `runningInPanes` sorts so that a
   * split reporting two gives the one that has been going longest.
   */
  const runningCommand = useWorkspace(
    (s) => runningInPanes(s, [paneId])[0]?.command ?? null,
  );
  /**
   * What this pane's broadcast mark says, or null when this pane is not in a broadcast.
   *
   * Subscribed here, in every member, rather than drawn once beside the focused pane:
   * `08-input-parity.md` asks for the state to be visible in every affected pane, and an
   * unfocused member is exactly the pane whose user needs telling. A store subscription
   * is what makes an unfocused member redraw when the set changes underneath it.
   *
   * The selector returns the finished sentence rather than the set, so zustand's identity
   * comparison is over one string: a pane re-renders when what it *says* changes and not
   * when a sibling's cwd moves.
   *
   * It reads `handlesByPane`, which is not reactive, and that is sound here rather than
   * lucky: the only two moments a member's handle gains or loses its backend id are the
   * spawn resolving and a reconnect starting, and each of those writes to the store in
   * the same breath — `markPaneRunning` and `setPaneConnecting` — so the selector is
   * re-run at exactly the points its answer changes.
   */
  const broadcastLabel = useWorkspace((s) => {
    const broadcast = s.broadcast;
    if (!broadcast?.paneIds.includes(paneId)) return null;
    let exited = 0;
    let starting = 0;
    let lost = 0;
    for (const id of broadcast.paneIds) {
      if (s.panes[id]?.exited) exited++;
      // Counted before "no session yet", because a pane that lost its supervisor has
      // one and cannot be written to — and the two are different sentences, one of
      // which resolves on its own within a frame and one of which does not.
      else if (s.panes[id]?.supervisorLost) lost++;
      else if (!handlesByPane.get(id)?.backendPaneId) starting++;
    }
    const tabs = new Set(broadcast.paneIds.map((id) => broadcastTabOf(broadcast, id))).size;
    return describeBroadcast(broadcast.paneIds.length, exited, starting, lost, tabs);
  });
  /**
   * Whether this pane is reading input it does not echo.
   *
   * Selected as a boolean rather than read off the pane record, so a pane rerenders when
   * this changes and not when anything else about it does.
   */
  const secureInput = useWorkspace((s) => Boolean(s.panes[paneId]?.secureInput));
  const markPaneExited = useWorkspace((s) => s.markPaneExited);
  const setPaneConnecting = useWorkspace((s) => s.setPaneConnecting);
  const markPaneRunning = useWorkspace((s) => s.markPaneRunning);
  const markPaneSupervisorLost = useWorkspace((s) => s.markPaneSupervisorLost);
  const supervisorChanged = useWorkspace((s) => s.supervisorChanged);
  const setPaneBackend = useWorkspace((s) => s.setPaneBackend);
  const markPaneBell = useWorkspace((s) => s.markPaneBell);
  const markPaneSecureInput = useWorkspace((s) => s.markPaneSecureInput);
  const setPaneCwd = useWorkspace((s) => s.setPaneCwd);
  const setPaneTitle = useWorkspace((s) => s.setPaneTitle);
  const setPaneProgress = useWorkspace((s) => s.setPaneProgress);
  const applyProgramStatusChange = useWorkspace((s) => s.applyProgramStatusChange);
  const setPaneAgentPaused = useWorkspace((s) => s.setPaneAgentPaused);
  const noteLogLine = useWorkspace((s) => s.noteLogLine);
  const noteBlockStarted = useWorkspace((s) => s.noteBlockStarted);
  const clearRunningBlocks = useWorkspace((s) => s.clearRunningBlocks);
  const requestClipboardWrite = useWorkspace((s) => s.requestClipboardWrite);
  const { noteClipboardReadAsked, noteClipboardReadRefused } = useWorkspace.getState();
  const setPaneNoBlocks = useWorkspace((s) => s.setPaneNoBlocks);
  const setPaneUnplacedBlocks = useWorkspace((s) => s.setPaneUnplacedBlocks);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  /** True while a dialog is layered over the workspace. */
  const blocked = useWorkspace(overlayOpen);

  /**
   * The Block cards this pane's terminal is holding, for the portals at the foot of the
   * render.
   *
   * A version number is what the hook compares, because `cardsOn` builds a fresh array
   * and identity comparison over one of those is an infinite render. The list is filtered
   * to the cards whose element exists: a decoration's element is created lazily by
   * `BufferDecorationRenderer`, the first time its row is inside the viewport, so a card
   * far up the scrollback has nothing to portal into and that is not a fault.
   */
  // Subscribed for the notification rather than for a value: `cardsOn` below reads the
  // module state directly, and this is what says when to read it again.
  useSyncExternalStore(subscribeCards, cardsVersion, () => 0);
  const term = handlesByPane.get(paneId)?.term;
  // The quick window hands down no chrome, and holds no grant for a save dialog.
  const canSave = useContext(PaneChromeContext) !== null;
  const cards = term ? cardsOn(term).filter((card) => card.element !== null) : EMPTY_CARDS;

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [pasteConfirm, setPasteConfirm] = useState<PasteConfirm | null>(null);
  const [openConfirm, setOpenConfirm] = useState<OpenConfirm | null>(null);
  const [heldPicture, setHeldPicture] = useState<HeldPicture | null>(null);
  const approving = useWorkspace((s) => paneHoldsApproval(s, paneId));
  const asking = pasteConfirm !== null || openConfirm !== null || heldPicture !== null || approving;
  useEffect(() => onAsking?.(asking), [asking, onAsking]);

  // A file dragged in from Finder types its path at this pane's prompt with no Return — the
  // same rule as every picker in this product, and for the same reason: what makes a drop
  // safe is reading the line at your prompt before pressing Return. `writeToPane` is the
  // one door that goes through, and it appends no carriage return.
  //
  // Registered against the element rather than written as React drag props, because with
  // `dragDropEnabled` on the page never receives a drag event at all. The paths come from
  // the operating system — the only place they exist, which `lib/filedrop.ts` measures and
  // explains — and `main.tsx` asks this registry which element the pointer was over.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    return registerFileDropTarget(surface, (paths) => {
      // The trailing space is for the next argument: a path dropped onto `claude ` is
      // usually not the end of the line.
      const wrote = writeToPane(paneId, `${shellLineForPaths(paths)} `);
      if (wrote !== "written") {
        useWorkspace.getState().pushNotice(paneWriteRefusal(wrote, t("app.notice.dropNoShell")));
      }
    });
  }, [paneId]);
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
  const mask = useMasked();
  /**
   * Lines between the bottom of the screen and the live end of the output, or 0.
   *
   * Nonzero is the whole of the pane's scroll state: it means the user scrolled up and
   * the viewport is being held there while output continues below. Held in React because
   * it changes at most once a frame and only while somebody is scrolled up — unlike the
   * bytes themselves, which never come near it.
   */
  const [behind, setBehind] = useState(0);
  /**
   * What vi-mode scrollback is doing, or null when the mode is off.
   *
   * Pushed here by `showScrollback` rather than read out of the handles, because the
   * keystrokes that change it arrive outside React and a component cannot subscribe to a
   * plain object. It changes once per keystroke, which is nothing beside the bytes.
   */
  const [scrollbackView, setScrollbackView] = useState<ScrollbackView | null>(null);
  /**
   * What has been typed into the pattern field.
   *
   * React's, unlike everything else about the mode: the field is an ordinary input with
   * focus, so the keys reaching it are the platform's and never pass through
   * `scrollbackKey` at all.
   */
  const [pattern, setPattern] = useState("");
  const patternRef = useRef<HTMLInputElement | null>(null);

  // Kept in a ref so the xterm callbacks below always read the current value
  // without needing to be rebuilt when settings change.
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;
  // Same reason: the mount effect below builds the terminal once and would otherwise
  // close over whichever appearance was in force on first render.
  const paneColoursRef = useRef({ paletteId });
  paneColoursRef.current = { paletteId };
  const fontRef = useRef({ fontFamily, fontSize });
  fontRef.current = { fontFamily, fontSize };
  const held = useWorkspace((s) => s.panes[paneId]?.tmuxCc?.held ?? null);
  const heldRef = useRef(held);
  heldRef.current = held;

  // Same reason, for the one listener that has to make this pane the active one
  // itself. The mount effect runs once per pane and would otherwise close over
  // whichever `onFocus` the first render happened to pass.
  const onFocusRef = useRef(onFocus);
  onFocusRef.current = onFocus;
  const activeRef = useRef(active);
  activeRef.current = active;
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // The answer to the dialog, carried out. Through `deliverPaste` rather than
  // `term.paste` so that a confirmed paste is framed by each pane that receives it, the
  // way an unconfirmed one is — the confirmation changed the answer, not the route.
  const sendPaste = useCallback((text: string) => {
    deliverPaste(paneId, text);
  }, [paneId]);

  /**
   * A selection was made in one of this pane's terminals.
   *
   * Two jobs, and the first one is why this is not simply the copy-on-select handler.
   * Recording *which* terminal it happened in is what lets ⌘C, the context menu and the
   * scrollback reader answer for the terminal the pointer was in; a pane has one again, so
   * the fact it records is that the live terminal was the one, and `selectionSource` is
   * where it is read. It happens whether or not copy-on-select is on, because it is a fact
   * about the pane and not a preference.
   *
   * Then the copy. A copy through this path is one the user made in Tervin, so it belongs
   * in the paste list on the same terms as a paste. Recorded before the write rather than
   * in its `.then`, because the clipboard call is best-effort: it is swallowed on refusal,
   * which is a permission fact about the browser and not a fact about what was selected.
   * Silent on refusal, because nobody pressed anything; this fires on a drag, and a rail
   * notice on every drag would be noise.
   *
   * It takes the terminal rather than reaching for `handles.term`, so a pane that grows a
   * second one cannot quietly give it half of the behaviour. It is a `useCallback` on the
   * pane id alone so the mount effect below may close over it without rebuilding anything.
   */
  const noteSelectionIn = useCallback(
    (source: Terminal) => {
      const handles = handlesByPane.get(paneId);
      if (!handles || handles.disposed) return;
      // A search is not a selection somebody made. See `searchDrivesSelection`.
      if (searchDrivesSelection) return;
      const selection = source.getSelection();
      if (!selection) return;
      handles.selectionFrom = source;
      if (!appearanceRef.current.copyOnSelect) return;
      void copyText(selection, handles.cover.isSelected());
    },
    [paneId],
  );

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
      // Taking a focused element out of the document fires no `blur`, so xterm went on
      // drawing a focused cursor in a pane the keyboard had left (#188). Told here; where
      // this pane is still the active one, the effect below focuses it again.
      if (term.textarea && document.activeElement !== term.textarea) {
        term.textarea.dispatchEvent(new FocusEvent("blur"));
      }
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
        // 2, and only the `bar` style reads it — xterm ignores it for `block` and
        // `underline`. 1px is xterm's default and is a hairline the eye loses against
        // output on a well this dark, particularly beside the wider stems the grid draws
        // at 15px; 2 is the narrowest width that stays a bar rather than becoming a
        // block. Not in `Appearance` and so not in `applyAppearance` below: it cannot
        // change while a pane is open, because there is no control that changes it.
        cursorWidth: 2,
        // From the resolved pair rather than from `a`: a pane opened from a profile
        // that names a font is built with it, instead of being built with the
        // workspace's and corrected a microtask later.
        fontFamily: fontRef.current.fontFamily,
        fontSize: fontRef.current.fontSize,
        lineHeight: a.lineHeight,
        ...terminalLook(a),
        scrollback: a.scrollback,
        // Built with it rather than set a microtask later: the first keystroke into a
        // restored pane arrives before the appearance effect below has run, and that
        // pane is the one most likely to be opened already scrolled up.
        scrollOnUserInput: a.scrollOnInput,
        ...terminalGround(toXtermTheme(findPalette(paneColoursRef.current.paletteId)), a),
        convertEol: false,
        // Set again before every keydown, from `optionAsMeta`; see `lib/optionmeta`.
        macOptionIsMeta: a.optionAsMeta === "both",
        rightClickSelectsWord: false,
        // Option is a widened click or a rectangle here (`onExpandClick`), and a rectangle one
        // cell wide would otherwise send the shell arrow keys.
        altClickMovesCursor: false,
        // What counts as a word for double-click. Configurable because a shell
        // command line tokenises differently from prose.
        wordSeparator: a.wordSeparators,
        // Announce output to assistive technology.
        screenReaderMode: a.screenReaderMode,
      });

      const fit = new FitAddon();
      term.loadAddon(fit);
      // Eager, unlike search and images, because its one caller cannot wait:
      // `serialisePane` answers synchronously inside the session save, and the save's
      // last chance to run is a `pagehide` the process may not outlive. A serializer
      // fetched on first use would answer null for exactly the save that matters —
      // the pane's history would be quietly absent from the restore. Its cost is
      // measured rather than removed: docs/PERFORMANCE.md, the memory table.
      const serialize = new SerializeAddon();
      term.loadAddon(serialize);
      // The widths the pane's holder measures with: without them, CJK and emoji misalign the grid.
      const graphemes = attachGraphemes(term);

      // ⇧Enter starts a line instead of submitting one. See `newlineWithoutSubmitting`.
      //
      // Through `term.input` rather than `api.ptyWrite`, because that is the door
      // `onData` watches: the bytes are attributed to the user, so they fan out to a
      // broadcast group exactly as typing does and are not mistaken for an answer
      // written back on a program's behalf.
      const optionHeld: OptionHeld = { left: false, right: false };
      // Its parser hooks go when the terminal is disposed, so nothing holds the disposable.
      const kitty = attachKittyKeyboard(term).flags;
      // Not where the program asked for a Tab in another form than `\t`: it goes as it came.
      const tab = new HeldTab(
        (event) =>
          encodeKey(event, kitty.current, false) === null ? askForTab(paneId) : null,
        () => !handles.disposed && term.input("\t"),
      );
      const typedMenu = new TypedMenu(
        term,
        () => promptLine(paneId, "typing"),
        (text) => typeAtPrompt(paneId, text),
        (line, alias) => {
          if (!expandAlias(paneId, line, alias)) useWorkspace.getState().pushNotice(t("aliasOffer.gone"));
        },
      );
      term.attachCustomKeyEventHandler((event) => {
        trackOption(optionHeld, event);
        // First, because a Tab still waiting goes to the shell before whatever this key sends.
        if (tab.takes(event) || typedMenu.takes(event)) return false;
        // An inline suggestion is typed only on its accept key, and only while it is drawn;
        // otherwise the key goes on to the shell exactly as before (#567).
        const suggested = isAcceptKey(event, useWorkspace.getState().appearance.suggestionAcceptKey)
          ? liftSuggestion(paneId)
          : null;
        if (suggested !== null) {
          event.preventDefault();
          typeAtPrompt(paneId, suggested.rest);
          return false;
        }
        if (event.type === "keydown") {
          // Read from the store rather than `appearanceRef`: this handler outlives the
          // component that built it when the pane is moved to another tab.
          const meta = optionIsMeta(useWorkspace.getState().appearance.optionAsMeta, optionHeld);
          if (term.options.macOptionIsMeta !== meta) term.options.macOptionIsMeta = meta;
        }
        // A key the kitty flags in force do not change falls through to the legacy
        // encoding, ⇧Enter's newline included. See `lib/kittykeyboard`.
        const bytes =
          encodeKey(event, kitty.current, term.options.macOptionIsMeta ?? true) ??
          newlineWithoutSubmitting(event);
        if (bytes === null) return true;
        // xterm does not do this for a key it has been told to ignore, and without it
        // the newline is also typed into the helper textarea that backs composition.
        event.preventDefault();
        term.input(bytes);
        // False, so xterm does not go on to send its own bytes for the key, a `\r` that
        // would submit the line this has just added a newline to.
        return false;
      });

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

      // Sixel and iTerm2 inline images, through a gate instead of an addon built at
      // mount: the addon loads on the first image-bearing sequence this pane's PTY
      // actually produces, and the DOM-renderer skip is the gate's `off` state — the
      // same decision, for the same reason, taken from the same `rendererMode` answer.
      const images = new ImageAddonGate(term, rendererMode !== "dom");

      // A host element must contain exactly one terminal.
      //
      // `Terminal.dispose()` does not reliably remove its own DOM, and React
      // StrictMode mounts every effect twice in development — so without this the
      // host accumulates orphaned `.xterm` elements. They stack vertically in
      // normal block layout, which is what put empty grey bands above and below
      // the live terminal.
      host.replaceChildren();
      openDetached(term, host);

      if (host.childElementCount !== 1) {
        api.uiLog(
          "warn",
          `pane ${paneId}: host holds ${host.childElementCount} children after open`,
        );
      }

      markRendererAttempt(rendererMode);

      const drawing = new PaneDrawing(term, rendererMode === "webgl");
      // "dom" needs no addon; it is xterm's built-in renderer.

      if (rendererReason) {
        pushNotice(rendererReason);
      }

      handles = {
        term,
        fit,
        held: heldRef.current && {
          grid: heldRef.current,
          fontSize: fontRef.current.fontSize,
          room: null,
        },
        // `clearPane`'s order: form A's decorations go before the rows they are anchored to.
        history: attachHistory(paneId, term, () => {
          disposeCardsOn(term);
          clearGrid(term);
        }),
        // Attached by the first search to touch this pane; see the lazy-addons section.
        field: new FieldKeeper(
          {
            empty: () => (paneAtPrompt(paneId) ? writableBackendId(handles) : null),
            hasKeyboard: () => document.activeElement === term.textarea,
            focusTerminal: () => term.focus(),
            spend: () => {
              const at = handles.prompt;
              if (at) at.entered = true;
              return () => {
                if (at) at.entered = false;
              };
            },
          },
          (why) => useWorkspace.getState().pushNotice(t(why)),
        ),
        foot: 0,
        search: null,
        serialize,
        kitty,
        graphemes,
        arriving: false,
        provisional: false,
        images,
        // One marker per command start, so the viewport can be mapped back to a command —
        // by the sticky header below and by ⌘↑/⌘↓ from outside.
        marks: [],
        startPairing: { marked: 0, evented: 0, rows: new Map(), events: new Map() },
        ends: {
          marked: 0,
          ordinalOf: new Map(),
          rows: new Map(),
          awaitingRow: new Map(),
          awaitingStart: new Map(),
        },
        pairingReported: false,
        markedCommandOpen: false,
        suggestion: null,
        colours: new PromptColours(term, () => promptContext(paneId)),
        tab,
        typedMenu,
        cover: new GridCover(term),
        guesses: new GuessLayer(term, () => guessesWanted(paneId)),
        selectionFrom: null,
        prompt: null,
        blockOpenedOnPrompt: null,
        noBlocksReason: null,
        unplacedBlocksReason: null,
        drawing,
        backendPaneId: null,
        supervisorLost: null,
        signedMarks: new Map(),
        aliases: NO_ALIASES,
        takingBack: null,
        earlyInput: [],
        reattach: null,
        respawn: null,
        offer: null,
        started: false,
        disposed: false,
        scrollback: null,
        hints: null,
        onScrollback: null,
        userInput: false,
        pointerGesture: false,
        requestPasteConfirm: null,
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
        const text = handles.cover.blankedRow(lineNumber - 1);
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
      if (!text) {
        const picture = clipboardImage(event.clipboardData);
        if (!picture) return;
        event.preventDefault();
        event.stopPropagation();
        void placePicture(writableBackendId(handles), picture, (path) => putPath(paneId, path), setHeldPicture);
        return;
      }
      // Recorded here, ahead of the gate below, because this is the point where Tervin
      // saw the text — which is what the list claims to hold. Whether the paste then
      // reaches the shell is a different question with a different answer, and a paste
      // somebody cancelled is one of the entries they are most likely to come back for.
      //
      // Named with the pane, which is what lets the store decline it: a paste into a
      // pane reading input it does not echo is a password on its way to a prompt, and
      // the paste ring is a list somebody can open later.
      noteClipboardText(text, paneId);
      // Every pane this paste will reach, not only the one with focus. See
      // `bracketedPasteEverywhere`: under broadcast the focused pane's answer was being
      // used to exempt shells that had never been asked.
      const shared = broadcastTargets(paneId);
      const verdict = pasteNeedsConfirmation(
        text,
        bracketedPasteEverywhere(paneId, term.modes.bracketedPasteMode),
      );
      // Nothing to arrange and nothing to ask: xterm's own handler does exactly what
      // `deliverPaste` would, so it is left to.
      if (!verdict.needed && shared.length === 0) return;
      event.preventDefault();
      // Stops the event reaching xterm at all. `preventDefault` alone would not:
      // xterm's handler ignores it and writes regardless.
      event.stopPropagation();
      if (verdict.needed) {
        setPasteConfirm({ text, reason: verdict.reason ?? "", lines: verdict.lines });
        return;
      }
      // Taken over from xterm so each member frames it for itself rather than receiving
      // the framing this pane's program asked for.
      deliverPaste(paneId, text);
    };
    host.addEventListener("paste", onPaste, true);

    // ⌘C over a covered value (#981). Ahead of xterm's own handler, for the paste's reason, and
    // it lets every other copy go on to it, where it is written inside the key press.
    const onCopy = (event: ClipboardEvent) => {
      if (!term.hasSelection()) return;
      const text = term.getSelection();
      const covered = handles.cover.isSelected();
      if (!holdsCopy(text, covered)) return;
      event.preventDefault();
      event.stopPropagation();
      void copyText(text, covered).then((wrote) => {
        if (wrote === false) pushNotice(t("pane.copy.refused"));
      });
    };
    host.addEventListener("copy", onCopy, true);

    // Mouse reports and xterm's alt-click cursor move are input this pane made about
    // *this* pane's grid. `Handles.pointerGesture` says why they must not fan out, and
    // why a flag around the DOM event is exact: both are emitted inside it.
    const onPointerEvent = (event: MouseEvent) => {
      // Only when something could actually be emitted — a program that has asked for
      // mouse reporting, or the Option-click xterm answers with arrow keys. Without this
      // the pane would arm and disarm a flag on every `mousemove`, which is sixty times a
      // second for a pointer crossing a pane that is not listening for it.
      if (term.modes.mouseTrackingMode === "none" && !event.altKey) return;
      handles.pointerGesture = true;
      // After the whole dispatch, not after this listener: xterm's own handlers run later
      // in the same event, and they are the ones that emit.
      queueMicrotask(() => {
        handles.pointerGesture = false;
      });
    };
    for (const kind of ["mousedown", "mouseup", "mousemove", "wheel"] as const) {
      host.addEventListener(kind, onPointerEvent as EventListener, true);
    }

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
    // shell's cursor as well. One gesture, one result. A drag from there is a rectangle, and
    // xterm is given the press after all: see `rectangleFrom`.
    //
    // `preventDefault` and `focus` are the first two things xterm's own handler does and
    // they are repeated here because it no longer runs: without them the click moves
    // focus to the document body and the next keystroke never reaches the shell.
    let endRectangle = () => {};
    const onExpandClick = (event: MouseEvent) => {
      if (startsRectangle(event)) return;
      endRectangle();
      if (!event.altKey || event.button !== 0) return;
      // A program that has asked for mouse reporting owns the mouse. Taking its clicks
      // would be Tervin deciding what Option-click means inside vim.
      if (term.modes.mouseTrackingMode !== "none") return;
      // The live terminal's own, which is the pane's only one: a card is decorations over
      // its rows, so the whole grid is inside this listener's host.
      const span = expandAtPointer(term, event.clientX, event.clientY);
      // Nothing resolved — a pane with no measured geometry. The click goes on to xterm
      // and behaves as it always has rather than being swallowed here.
      if (!span) return;
      event.preventDefault();
      event.stopPropagation();
      selectSpan(term, span);
      term.focus();
      endRectangle = rectangleFrom(event);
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

    // ------------------------------------------------- click to move the cursor
    //
    // A plain click on the line at a marked prompt moves the shell's cursor there (#573).
    // On release and only where it was pressed, so a drag is still a selection and a
    // double-click is still a word. Through `term.input` as not typed, so it reaches this
    // pane's shell the way a pressed arrow does and does not fan out to a broadcast group,
    // whose panes have other lines at other columns.
    let promptPress: { x: number; y: number } | null = null;
    const onPromptPress = (event: MouseEvent) => {
      const plain =
        event.button === 0 &&
        event.detail <= 1 &&
        // A press on a cover shows what is under it.
        !(event.target as Element).closest(".secret-cover") &&
        !event.altKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey;
      promptPress = plain ? { x: event.clientX, y: event.clientY } : null;
    };
    const onPromptRelease = (event: MouseEvent) => {
      const press = promptPress;
      promptPress = null;
      if (!press || press.x !== event.clientX || press.y !== event.clientY) return;
      const keys = promptMoveKeys(
        term,
        handles.prompt?.far ? null : handles.prompt,
        handles.markedCommandOpen,
        event.clientX,
        event.clientY,
      );
      if (keys) term.input(keys, false);
    };
    host.addEventListener("mousedown", onPromptPress, true);
    host.addEventListener("mouseup", onPromptRelease, true);

    // -------------------------------------------------------- copy on select
    //
    // The whole of it is `noteSelectionIn`, which every card's terminal subscribes to as
    // well: a selection made in a card is a selection made in this pane, and a handler
    // that lived here would have been the live terminal's alone.
    const selectionSub = term.onSelectionChange(() => noteSelectionIn(term));

    // ------------------------------------------------------------------- focus
    //
    // The keyboard can reach this terminal without a mousedown on the surface: Tab, an
    // assistive technology, a script. The focus line is drawn from the store's active pane,
    // so it is moved here too, or the line and the keyboard name two panes (#188). Only
    // from an inactive pane, because the active one's own `term.focus()` lands here as well.
    // The text area's own event: xterm's public API has no focus event.
    const keyboard = term.textarea;
    const onKeyboardFocus = () => {
      if (!handles.disposed) handles.field.keyboardIsIn("terminal");
      if (!handles.disposed && !activeRef.current) onFocusRef.current();
    };
    keyboard?.addEventListener("focus", onKeyboardFocus);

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
      if (a.audibleBell && !paneIsMuted(paneId)) soundBell();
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
    let sayStarted: (() => void) | null = null;
    const restoreScrollback = async () => {
      if (handles.disposed) return;
      // A pane brought back by Reopen holds its output in memory, and its banner says the rest.
      const reopened = useWorkspace.getState().panes[paneId]?.reopened;
      if (reopened) {
        if (reopened.output) term.write(faintRestored(reopened.output));
        term.write(reopenedBanner(reopened.closedAt));
        return;
      }
      // The first pane of a window with nothing to restore can hold a command too (#487).
      if (!restoreKey) return offerKeptBack();
      try {
        // The backend refuses to return output saved against a different program, so a
        // local shell's history cannot reappear inside an SSH session.
        // A command held back at this restore is what the saved output was filed under.
        const wroteIt =
          program ?? useWorkspace.getState().panes[paneId]?.heldCommand?.program ?? null;
        const saved = await api.scrollbackLoad(restoreKey, wroteIt);
        if (saved && !handles.disposed) {
          // One card at the first prompt, named for where it came from (spec 049, Q2's default).
          handles.history.markSource("restore");
          // Faint, so the rows themselves read as old and not only the line under them.
          term.write(faintRestored(saved));
          // Said plainly, because a restored screen is indistinguishable from a live one
          // and someone could otherwise believe a command is still running.
          term.write(replayedBanner());
        }
      } catch {
        // A pane with no history is the normal case, not a failure worth a notice.
      }
      if (handles.disposed) return;
      // Whether or not anything was saved: this path is only reached when no supervisor
      // handed the pane back, so what starts below is new, and the pane says so.
      offerKeptBack();
      // Said when the start is seen, not here: the spawn can still fail (#488).
      sayStarted = () => term.write(newShellBanner(new Date().toISOString(), program));
    };

    /** Say and offer what this pane was opened with, where a launch of Tervin did not run it. */
    function offerKeptBack() {
      const restored = useWorkspace.getState().panes[paneId];
      const restoredAgent = restored?.restoredAgent;
      // Only for a pane that was on this machine: a session seen over ssh is on the other one,
      // and the shell about to start here is not (#409).
      const resume = restoredAgent && !restored?.remote ? resumeCommand(restoredAgent) : null;
      if (restoredAgent) term.write(restoredAgentBanner(restoredAgent, resume));
      // The session's own resume comes first: the pane has one prompt, and the saved command
      // would start the same agent again from its beginning.
      const keptBack = resume || !restored?.offerHeld ? undefined : restored.heldCommand;
      const held = keptBack ? heldCommandLine(keptBack) : null;
      if (keptBack) {
        term.write(
          paneNote("what this pane was opened with may start an agent, so Tervin did not start it"),
        );
      }
      const offer = resume ?? held;
      // Offered at the new shell's prompt and typed only on a press (#334): a resume starts a
      // process and can spend tokens. Only here, so a pane handed back, where the agent may
      // still be reading its input, is never offered it.
      if (offer) {
        useWorkspace.getState().setPendingCommand(paneId, offer);
        promptWait ??= setTimeout(() => {
          promptWait = null;
          offerStoredCommand();
        }, PROMPT_WAIT_MS);
      } else if (restoredAgent) {
        useWorkspace.getState().clearPendingCommand(paneId);
      }
    }

    /**
     * Mark this pane as having unsaved output, once the output is in the buffer a save reads.
     * Marked as it arrived, a checkpoint in between would save the pane without it and clear
     * the mark.
     */
    const noteOutput = () =>
      term.write("", () => {
        if (!handles.disposed) unsavedOutput.set(paneId, ++outputCount);
      });

    /** The host holds this pane for another window: said once all it sent before is drawn. */
    const saidHeld = (move: number) => handles.images.writeAfter("", () => paneHeld(paneId, move));

    /** Draw a pane that comes from another window, and take its session once it is drawn. */
    const startMoved = async (moved: ArrivingPane) => {
      const { backendId } = moved;
      handles.arriving = handles.provisional = true;
      handles.colours.started(undefined, false);
      // From the start: the host keeps what is typed at a pane on its way, in one queue for both
      // windows, and its first event can come before the answer that it is this window's.
      handles.backendPaneId = backendId;
      if (backendId) sendEarlyInput(backendId);
      else handles.earlyInput = null;
      let secure = false;
      try {
        await unpackPane(handles, moved.state, moved.screen);
        // Its events are the other window's until this one takes it, so all must be heard first.
        await Promise.all([
          startedUnlisten,
          finishedUnlisten,
          cwdUnlisten,
          integrationUnlisten,
          titleUnlisten,
          progressUnlisten,
          programStatusUnlisten,
          agentPausedUnlisten,
          clipboardUnlisten,
          clipboardReadUnlisten,
          clipboardReadAskedUnlisten,
          secureInputUnlisten,
          exitUnlisten,
          supervisorUnlisten,
        ]);
        secure = await moved.ready(
          backendId
            ? api.outputChannel(
                (bytes, signedMarks, parsed) => {
                  if (handles.disposed) return parsed?.();
                  noteSignedMarks(handles, signedMarks);
                  handles.images.write(bytes, parsed);
                  noteOutput();
                },
                undefined,
                saidHeld,
              )
            : null,
        );
      } catch (e) {
        // It stayed where it was. Taking this copy down must not end it.
        handles.backendPaneId = null;
        moved.failed(e);
        void api.uiLog("info", `pane ${paneId} did not arrive: ${describeError(e)}`);
        return;
      }
      handles.provisional = false;
      if (handles.disposed) {
        // Closed here while the host was handing it over, so it is this window's to end.
        if (backendId) void api.ptyClose(backendId).catch(() => {});
        return;
      }
      if (backendId) {
        // An exit that was held is heard by now, and its session is not one to take back.
        if (!useWorkspace.getState().panes[paneId]?.exited) setPaneBackend(paneId, backendId);
        markPaneSecureInput(paneId, heardSecure ?? secure);
        handles.field.passwordRead();
        readMissedFinishes();
      }
      noteOutput();
      handles.images.writeAfter("", () => {
        handles.arriving = false;
        const at = term.element?.parentElement;
        if (handles.disposed || !at) return;
        safeFit(handles, at);
        if (backendId) void api.ptyResize(backendId, term.cols, term.rows);
      });
    };

    /** A command that ended between the other window's reading and this one's listening. */
    const readMissedFinishes = () => {
      for (const { blockId, paneId: of } of Object.values(useWorkspace.getState().runningBlocks)) {
        if (of !== paneId) continue;
        void api
          .blockGet(blockId)
          .then((block) => {
            const { runningBlocks, noteBlockFinished } = useWorkspace.getState();
            if (!block || block.status === "running" || handles.disposed || !runningBlocks[blockId]) return;
            finishRead.add(blockId);
            noteBlockFinished(blockId, block.status);
            routeBlockFinish({ ...block, preview: "" });
          })
          .catch(() => {});
      }
    };

    /** What the last `pane://secure-input` said, where one came: it is newer than any answer. */
    let heardSecure: boolean | null = null;

    /** Blocks closed from the store, whose event may still be on its way. */
    const finishRead = new Set<string>();

    /**
     * Take back the session this pane was running, if a supervisor still has it.
     *
     * Resolves to whether this pane is now showing a session it did not start. That is
     * the only question the caller has: everything a reattach differs in — no saved
     * history is replayed, no line claims nothing is running — follows from it.
     *
     * Every route to `false` here is a pane with nothing to take over, and they are
     * different facts rather than one: no id was saved, no daemon is listening, the
     * daemon has never heard of the id, or it watched that pane finish. None of them
     * is an error to show — a fresh shell in a restored pane is the ordinary outcome
     * and has its own honest line — so the reason is logged rather than raised.
     */
    const attachPty = async (): Promise<boolean> => {
      const pane = useWorkspace.getState().panes[paneId];
      const attachId = pane?.attachId;
      if (!attachId || handles.disposed || handles.backendPaneId) return false;
      return takeBackSession(attachId);
    };

    /**
     * Ask a supervisor for `sessionId` and stream this pane from wherever it is.
     *
     * One route for both moments a pane asks: at mount, for a session a saved snapshot
     * recorded, and from the pane's own strip, for a session this window lost sight of
     * mid-run. They differ in what the caller does with the answer and in nothing else,
     * and two copies of this would be free to disagree about the one thing that matters
     * — whether a pane showing a replay is showing something live.
     */
    const takeBackSession = async (sessionId: string): Promise<boolean> => {
      const pane = useWorkspace.getState().panes[paneId];
      // Whether this is the mid-session offer rather than a restore at launch. Read
      // before the round trip, because taking the session back is what clears it.
      const wasLost = Boolean(pane?.supervisorLost);
      // A replay's marks were read the first time round and have no events coming, so none
      // of them releases a card; the replay becomes one card at the next real prompt.
      handles.history.suspend();
      // Nothing is cleared until something has arrived to put there: a supervisor that
      // refuses leaves the last screen where it is.
      let ready = !wasLost;
      let laidOutFor: api.ReplayBoundary["size"] | null = null;
      const taking: TakingBack = {
        sessionId,
        answered: false,
        parsed: false,
        secureInput: null,
        integration: [],
        held: [],
        notice: null,
        ended: null,
        settle: () => {
          if (!taking.answered || !taking.parsed || handles.takingBack !== taking) return;
          handles.takingBack = null;
          if (handles.disposed) return;
          if (taking.ended) {
            taking.ended();
            return;
          }
          if (taking.notice) useWorkspace.getState().pushNotice(taking.notice);
          taking.integration.forEach(integrationChanged);
          // A session that would not take the size it was asked for is asked once more, now
          // that the program can redraw for it.
          if (laidOutFor?.[0] !== term.cols || laidOutFor[1] !== term.rows) {
            void api.ptyResize(sessionId, term.cols, term.rows);
          }
          // And whatever became of this pane's own size while its screen was on the way.
          const at = term.element?.parentElement;
          if (at) safeFit(handles, at);
        },
      };
      handles.takingBack = taking;
      // Its shell can have changed them since, and a replay need not hold that.
      handles.aliases = NO_ALIASES;
      const readyForReplay = () => {
        if (ready) return;
        ready = true;
        const covered = term.buffer.active.type === "alternate";
        handles.images.writeAfter(
          makeRoomForReplay(term.rows, covered ? lookingAgainBanner() : ""),
        );
      };
      // Behind whatever the last session wrote that is not read yet.
      handles.images.writeAfter("", () => handles.graphemes.begin(true));
      try {
        const response = await api.ptyAttach(
          sessionId,
          pane?.cwd ?? cwd ?? null,
          { cols: term.cols, rows: term.rows },
          (bytes, signedMarks, parsed) => {
            if (handles.disposed) return parsed?.();
            readyForReplay();
            noteSignedMarks(handles, signedMarks);
            handles.images.write(bytes, parsed);
            noteOutput();
          },
          // The boundary, on the same channel as the bytes and therefore after all of
          // them: everything written so far is the past, and what comes next is live.
          (boundary) => {
            if (handles.disposed) return;
            readyForReplay();
            taking.notice = reattachedNotice(boundary);
            laidOutFor = boundary.size;
            // Everything written so far is output the supervisor is repeating, and the
            // backend read it the first time round: a `133;C` inside it has no
            // `block://started` coming, and one of those rows left counted would be
            // handed to the next command that really does start, whose card's header
            // would then be drawn somewhere up in the replay. The credit goes with it,
            // for the mirror of the same reason: events this window answered before it
            // lost sight of the session are not owed a mark by the shell it has just
            // been handed back.
            //
            // Inside a write callback, and that is the whole of what makes it work.
            // Arriving on the bytes' own channel puts this after the last `onOutput`,
            // but `term.write` only *queues* those bytes: `WriteBuffer` parses them from
            // a timer, so at this moment the replay is unparsed and its marks have not
            // been seen. Cleared here, this would empty a list that is already empty and
            // the replay's own marks would go in behind it, which is exactly the entries
            // it exists to remove. The callback runs when the queue reaches it, which is
            // after the replay and before anything live. Same mechanism, same reason, as
            // the `block://started` handler. Through the image gate, because a replay
            // with an image in it is held there until the addon has loaded.
            //
            // It is also when xterm stops answering the past, which `onData` waits for.
            handles.images.writeAfter("", () => {
              if (handles.disposed) return;
              forgetBlockStarts();
              handles.history.resume("replay");
              handles.graphemes.live();
              taking.parsed = true;
              taking.settle();
            });
          },
          saidHeld,
        );
        if (handles.disposed) return false;
        if (!response.alive) {
          // The daemon remembers this pane and remembers it finishing. Nothing to
          // take over, and the restored history plus its own line is the honest
          // rendering of that.
          handles.takingBack = null;
          reportNotTakenBack(
            "the supervisor still remembers this session and watched it finish",
          );
          handles.history.resume(null);
          return false;
        }
        // Before anything can be written to the pane or fanned out from it: both turn on
        // whether it is reading a password.
        markPaneSecureInput(paneId, taking.secureInput ?? response.secure_input);
        // Whether one was read before this window had the pane is not known.
        handles.field.passwordRead();
        taking.answered = true;
        handles.backendPaneId = response.pane_id;
        // The gate on this pane's write paths comes off here and nowhere else: a pane
        // is writable exactly when this window has a connection carrying it, which is
        // what an attach that answered proves.
        handles.supervisorLost = null;
        if (!taking.ended) {
          sendEarlyInput(response.pane_id);
          for (const { bytes, typed } of taking.held) {
            void api.ptyWrite(response.pane_id, bytes);
            if (typed) broadcastWrite(paneId, bytes);
          }
        }
        setPaneBackend(paneId, response.pane_id);
        // The shell a command was held in for want of an answer is what came back, so the
        // command is held again rather than taken for what runs here (#489).
        useWorkspace.setState((s) => {
          const now = s.panes[paneId];
          if (!now?.program || !now.heldCommand?.unasked) return {};
          const { program: _ran, args: _with, remote: _far, ...held } = now;
          return { panes: { ...s.panes, [paneId]: held } };
        });
        markPaneRunning(paneId);
        // What ran while another window or none held it was not seen here.
        handles.colours.started(undefined, false);
        taking.settle();
        return true;
      } catch (e) {
        handles.takingBack = null;
        void api.uiLog("info", `pane ${paneId} could not be reattached: ${describeError(e)}`);
        reportNotTakenBack(describeError(e));
        handles.history.resume(null);
        return false;
      } finally {
        // The other edge of the loss, and it is asked on every outcome rather than only
        // on the one that worked. `Terminals::attach` reconnects the client that
        // `SupervisorStatus.lost` is read from before it asks anything, so a supervisor
        // that answered at all — even to say it has never heard of this pane — is one
        // this window can reach again, and the row saying "unreachable" is now the
        // stale one. Which errors mean that is not a judgement to make here: Rust holds
        // the connection and is asked. Skipped for a restore at launch, where the
        // bootstrap read is already the current answer.
        if (wasLost && !handles.disposed) supervisorChanged();
      }
    };

    /**
     * What a pane that asked for its session back and did not get it is told.
     *
     * Only for a pane that had one to lose. At mount this path is the ordinary case —
     * a snapshot from a window that owned its own panes, a daemon that has since been
     * stopped — and the pane already says the right thing about it through
     * `replayedBanner`, so a second sentence would be noise. After a disconnection it
     * is the answer to a question the user asked by pressing a button, and the reason
     * replaces the one on the strip so the offer stops repeating a stale account.
     */
    const reportNotTakenBack = (reason: string) => {
      if (handles.disposed || !handles.supervisorLost) return;
      term.write(notTakenBackBanner(reason));
      handles.supervisorLost = reason;
      markPaneSupervisorLost(paneId, reason);
    };

    /** Hand a session that has just answered what was typed while the pane waited for it. */
    const sendEarlyInput = (sessionId: string) => {
      const early = handles.earlyInput ?? [];
      handles.earlyInput = null;
      if (handles.disposed) return;
      for (const bytes of early) void api.ptyWrite(sessionId, bytes);
    };

    /** Directories reported while a spawn is unanswered, by the host's pane id; null between. */
    let earlyCwds: Map<string, string> | null = null;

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
      // What a restore held back runs here only on a press, and only where it is how the pane
      // reached its host (#435). `again` is that press; a first start never reads it.
      const runs = pane?.program ?? program;
      const held = again && !runs && pane?.remote ? hostCommand(pane) : null;
      const launched = runs ?? held?.program ?? null;
      // An `ssh` starts again where it first started, not where the far side reports (#531).
      const ssh = launched !== null && hostCommand({ program: launched }) !== null;
      const startIn = (ssh ? pane?.launchCwd : undefined) ?? pane?.cwd ?? cwd ?? null;
      if (ssh && startIn !== null && pane && pane.launchCwd !== startIn) {
        useWorkspace.setState((s) => {
          const now = s.panes[paneId];
          return now ? { panes: { ...s.panes, [paneId]: { ...now, launchCwd: startIn } } } : {};
        });
      }

      handles.earlyInput ??= [];
      handles.aliases = NO_ALIASES;
      if (again) {
        setPaneConnecting(paneId, true);
        // Said in the terminal as well as in the banner. The scrollback above belongs
        // to a session that has ended, and nothing on screen would otherwise mark
        // where the old one stopped and the new one began.
        //
        // Two wordings, because a pane reaching here after losing its supervisor has not
        // watched anything end. "The one above has ended" would be exactly the invented
        // observation this whole path exists to avoid, written into the terminal where it
        // outlives every strip and banner around it.
        term.writeln(
          pane?.supervisorLost
            ? "\r\n\x1b[90m[starting a new session: whatever was running above is not " +
                "resumed and may still be running where this window cannot see it]\x1b[0m"
            : "\r\n\x1b[90m[starting a new session: the connection above has ended and is not resumed]\x1b[0m",
        );
      }

      // The shell's first bytes can arrive before the spawn's own answer; either is the start.
      const started = () => {
        if (!handles.disposed) sayStarted?.();
        sayStarted = null;
      };
      const reported = (earlyCwds = new Map<string, string>());
      const startArgs = held?.args ?? pane?.args ?? paneArgs ?? [];
      const startEnv = pane?.env ?? paneEnv ?? [];
      const fallbackCwd = pane?.fallbackCwd ?? null;
      // One shell takes the place `split-pane` held. Starting another here is the person's act.
      const spentToken = () =>
        useWorkspace.setState((s) => {
          const now = s.panes[paneId];
          return now?.splitToken ? { panes: { ...s.panes, [paneId]: { ...now, splitToken: undefined } } } : {};
        });
      const { graphemes } = useWorkspace.getState().appearance;
      handles.images.writeAfter("", () => handles.graphemes.begin(graphemes));
      void api
      .ptySpawn(
        {
          cwd: startIn,
          fallback_cwd: fallbackCwd,
          cols: term.cols,
          rows: term.rows,
          // Absent for a plain shell; set for SSH, tmux and agent panes.
          program: launched,
          args: startArgs,
          env: startEnv,
          ...(pane?.variableSet ? { variable_set: pane.variableSet } : {}),
          thread_id: threadId,
          ...(graphemes ? { graphemes } : {}),
          ...(pane?.splitToken ? { split_token: pane.splitToken } : {}),
        },
        (bytes, signedMarks, parsed) => {
          if (handles.disposed) return parsed?.();
          started();
          noteSignedMarks(handles, signedMarks);
          handles.images.write(bytes, parsed);
          noteOutput();
        },
        saidHeld,
      )
      .then((response) => {
        spentToken();
        // Closed before its shell had an id to close it by: nothing else knows this one is there.
        if (handles.disposed) {
          void api.ptyClose(response.pane_id).catch(() => {});
          return;
        }
        started();
        handles.backendPaneId = response.pane_id;
        sendEarlyInput(response.pane_id);
        // The same id, in the one place a session snapshot can read it. The handle is
        // where the keystroke path reads it from and must stay; this copy is what
        // makes the pane findable again by the process that comes after this one.
        setPaneBackend(paneId, response.pane_id);
        // A session is running here again, so the pane stops reporting the exit it
        // was showing. A no-op on a first spawn, which is why it is safe to do here
        // rather than only on the reconnect path.
        markPaneRunning(paneId);
        handles.colours.started(response.shell, startArgs.length === 0 && startEnv.length === 0 && !pane?.variableSet);
        // Anything but `ssh` is running on this machine, whatever the pane was saved as.
        if (!launched || !hostCommand({ program: launched })) {
          useWorkspace.getState().markPaneLocal(paneId);
        }
        // Starting a new session is the other way a lost connection comes back:
        // `Terminals::spawn` reconnects before it spawns, so a daemon that answered
        // here is one this window can reach again. Same reason as the attach path.
        if (pane?.supervisorLost) supervisorChanged();
        // The shell's own report beats where it was started: a startup file can `cd`.
        const at = reported.get(response.pane_id) ?? (response.fell_back ? fallbackCwd : null);
        earlyCwds = null;
        if (at) setPaneCwd(paneId, at);
        if (response.fell_back && !handles.disposed) {
          pushNotice(t("app.notice.directoryGone", { gone: startIn ?? "", root: fallbackCwd ?? "" }));
        }
        // Integration is injected automatically, so this only fires when it
        // genuinely could not be — and then it says why.
        if (!response.integration_installed) {
          // Kept as well as shown, because ⌘↑ and ⌘↓ have to be able to answer the same
          // question later. Stored as the finished sentence rather than the parts, so
          // the two paths raise one identical notice that `pushNotice` de-duplicates
          // instead of two that say the same thing differently.
          handles.noBlocksReason =
            response.integration_note ??
            t("terminalPane.commandsInThisPaneWill", { shell: response.shell ?? t("terminalPane.thisShell") });
          // Shown in the rail whatever this pane was opened as. A pane running `ssh` to
          // a host with no hook is the case 04.4 exists for, and it is the one case that
          // sends no runtime signal at all: nothing local ever brackets a command there,
          // so `pane://integration` never fires and this sentence is the only thing that
          // will ever be said. Silence would be the defect.
          setPaneNoBlocks(paneId, handles.noBlocksReason);
          // The notice is louder and is kept for the surprise. A shell Tervin launched
          // and could not inject into is one — the user asked for a shell and did not
          // get the product's main feature. A pane opened to run `ssh`, tmux or an agent
          // is not: Tervin declined to reconfigure something that is not its shell, and the
          // rail says so.
          if (!launched) pushNotice(handles.noBlocksReason);
        }
      })
      .catch((e) => {
        // The request has been answered, badly. Left as "Connecting" the pane would
        // wait for something that is not coming.
        spentToken();
        earlyCwds = null;
        handles.earlyInput = null;
        setPaneConnecting(paneId, false);
        term.writeln(`\x1b[31mCould not start a shell: ${describeError(e)}\x1b[0m`);
        // The strip lies over the row that was just written, so the strip says it too.
        if (!handles.disposed && useWorkspace.getState().panes[paneId]?.supervisorLost) {
          handles.supervisorLost = describeError(e);
          markPaneSupervisorLost(paneId, handles.supervisorLost);
        }
      });
    };

    // Reassigned on every mount, so a pane that moved between tabs reconnects into
    // the terminal it is drawn in now.
    handles.respawn = () => {
      // Made to the shell this one replaces.
      withdrawOffer();
      startPty(true);
    };
    handles.images.onReleased = noteOutput;
    handles.images.onRefused = () => pushNotice(t("terminalPane.outputLost"));
    handles.reattach = () => {
      const sessionId = handles.backendPaneId;
      if (!sessionId || handles.takingBack) return;
      // Written before the request goes out, so the replay that follows arrives under a
      // line saying it is one. Without it the supervisor's buffer would print a second
      // copy of output already on this screen with nothing to mark where the repeat
      // began.
      term.write(lookingAgainBanner());
      void takeBackSession(sessionId);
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
     *
     * On the handle rather than in this closure, because it has to outlive the component:
     * a pane that is re-parented gets a second mount, and both halves matter. Starting
     * again would print the restored history a second time and spawn a shell nothing
     * reads from; not starting at all would leave a pane detached in its first two frames
     * with no shell forever.
     */
    /**
     * Bind a tmux control-mode pane: the capture of its current screen arrives
     * first on the same channel as everything after it, so there is no history to
     * restore and no supervisor to ask — the two steps `startPane` runs for every
     * other pane. The backend id is the pane's own id, minted by the attach, which
     * is what lets the ordinary write and resize paths reach tmux unchanged.
     */
    const startTmuxCc = () => {
      // Said first where tmux follows it, so the capture is taken at the size it is drawn at.
      const tellRoom = () => {
        const { cols, rows } = handles.held?.room ?? term;
        void api.ptyResize(paneId, cols, rows);
      };
      if (useWorkspace.getState().panes[paneId]?.tmuxCc?.tmuxId) tellRoom();
      // What the pane was made with, so that a mark can withdraw it.
      handles.noBlocksReason = useWorkspace.getState().panes[paneId]?.noBlocksReason ?? null;
      void api
        .tmuxCcOpenPane(paneId, (bytes, signedMarks, parsed) => {
          if (handles.disposed) return parsed?.();
          noteSignedMarks(handles, signedMarks);
          handles.images.write(bytes, parsed);
        })
        .then((known) => {
          // The connection can end while this was asked, and an earlier answer does not undo that.
          if (handles.disposed || useWorkspace.getState().panes[paneId]?.supervisorLost) return;
          handles.backendPaneId = paneId;
          if (known) {
            heardOfShell(known);
            integrationChanged(known);
          }
          sendEarlyInput(paneId);
          setPaneBackend(paneId, paneId);
          markPaneRunning(paneId);
          // The grid this window is drawing at, which tmux has not been told: the
          // attach stated a client size before this pane's terminal existed. Sent
          // through the ordinary resize path, which routes it to `resize-pane` —
          // advisory, because the layout is tmux's own.
          tellRoom();
        })
        .catch((e) => {
          term.writeln(`\x1b[31mCould not open this tmux pane: ${describeError(e)}\x1b[0m`);
          const pane = useWorkspace.getState().panes[paneId];
          if (pane?.remote && !pane.supervisorLost) {
            markPaneSupervisorLost(paneId, t("host.lost", { host: pane.sshProfile ?? "" }));
          }
        });
    };

    const startPane = () => {
      if (handles.disposed || handles.started) return;
      handles.started = true;
      const moved = arrivingPane(paneId);
      if (moved) {
        void startMoved(moved);
        return;
      }
      // A control-mode pane first: it has no saved scrollback to restore and no
      // supervisor to attach to — its opening screen is the capture tmux takes on
      // the stream, and asking the daemon about an id it never issued would be a
      // round trip to hear "no such pane".
      if (useWorkspace.getState().panes[paneId]?.tmuxCc) {
        startTmuxCc();
        return;
      }
      // The attach comes first, and it decides whether the rest happens at all. A
      // pane that took its old session back has its history from the supervisor —
      // the bytes that session actually wrote, ending where the daemon says they do
      // — so replaying a saved copy on top would print an overlapping second version
      // of it under a line saying nothing above is running.
      void attachPty().then((attached) => {
        if (attached) useWorkspace.getState().clearPendingCommand(paneId);
        if (attached || handles.disposed) return;
        // The shell is not made to wait on a database read completing successfully,
        // because a slow restore must not delay a usable prompt.
        return restoreScrollback().finally(startPty);
      });
    };

    // A pane from another window needs no measure to be drawn, and a covered window runs no
    // frames. After this effect, because it waits for the listeners registered below.
    if (arrivingPane(paneId)) setTimeout(startPane);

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

    /**
     * How far the screen is from the live end, at most once a frame.
     *
     * Coalesced, and the coalescing is the point rather than a refinement. xterm fires
     * `onScroll` once per line the *buffer* scrolls, whether or not the view moved with
     * it — which is what keeps this number true while a build log streams under a pane
     * that is scrolled up, and is also what would put a React render on every line of
     * that log. The header beside it can afford to be synchronous because its value is
     * the same string on almost every one of those events and React drops a set that
     * changes nothing; this value changes on all of them.
     */
    let behindFrame: number | null = null;
    /** The last distance handed to React, so the common case can be recognised here. */
    let reportedBehind = 0;
    const scheduleBehind = () => {
      if (behindFrame !== null) return;
      const buffer = term.buffer.active;
      // Nothing behind and nothing drawn: a pane at the live end, which is where a pane
      // spends nearly all of its life and all of the time it is under load. It costs two
      // property reads per scrolled line here, against a frame callback and a React
      // update that would change nothing.
      if (reportedBehind === 0 && buffer.baseY === buffer.viewportY) return;
      behindFrame = requestAnimationFrame(() => {
        behindFrame = null;
        if (handles.disposed) return;
        const live = term.buffer.active;
        reportedBehind = linesBehind(live.viewportY, live.baseY);
        setBehind(reportedBehind);
      });
    };

    /**
     * Once for everything that moves in one turn. xterm fires `onScroll` for every line it scrolls,
     * and the header is looked up among every command of the pane: done at each line it was a
     * third of the time a scrolling program took, and more with every command run. A microtask
     * comes after the slice xterm was parsing, and before the frame that draws it.
     */
    let moved = false;
    const viewportMoved = () => {
      if (moved) return;
      moved = true;
      queueMicrotask(() => {
        moved = false;
        recomputeSticky();
        if (!handles.disposed) scheduleBehind();
      });
    };

    // `onScroll` is the whole of scrolling since xterm.js 6.0.0, and it was not before.
    //
    // A second listener stood here until then, on the viewport element's DOM `scroll`
    // event, because `onScroll` missed exactly the half a human performs: 5.5's
    // `Viewport.handleWheel` scrolled by writing `scrollTop`, and the `scroll` event that
    // followed reached `_handleScroll`, which asked the buffer to move with
    // `suppressScrollEvent: true`, so `BufferService.scrollLines` fired nothing. Wheel,
    // trackpad and scrollbar drag moved the view in silence, leaving the strip absent in
    // the one case it exists for.
    //
    // 6.0.0 routes every scroll through the viewport's scrollable element and asks for
    // the move with the flag off (`super.scrollLines(amount, false)`), so a wheel now
    // fires `onScroll` like the keyboard does. The extra listener would be both
    // unnecessary and inert: `.xterm-viewport` no longer scrolls and emits nothing.
    // `a_wheel_scroll_reaches_the_strip_the_same_way_the_keyboard_does` in
    // `terminal-scroll.dom.test.tsx` drives a real wheel event and is what holds this.
    const scrollSub = term.onScroll(viewportMoved);
    // Also on resize: reflow moves every marker, so a header correct a moment ago can
    // become the wrong one without any scrolling at all.
    const resizeStickySub = term.onResize(viewportMoved);
    // And on the buffer changing under both of them. A full-screen program switches to
    // the alternate screen, which scrolls nothing and so emits none of the events above
    // — leaving whatever the normal buffer was showing when `vim` started: a header for a
    // command whose output is no longer on screen, and a strip offering to jump to the
    // bottom of a buffer nobody is looking at.
    const bufferSub = term.buffer.onBufferChange(viewportMoved);

    // And the mode goes with it. A full-screen program keeps no scrollback, so a vi
    // cursor drawn over `vim`'s own screen would be a second cursor on rows that are not
    // the ones it was placed on — and the keys it swallows are the ones the editor needs.
    const altScreenSub = term.buffer.onBufferChange(() => {
      if (term.buffer.active.type !== "normal") exitScrollback(paneId);
      // The grid stays on the terminal's own surface on the alternate screen (spec 048
      // retired the second well), so a buffer switch re-themes nothing.
      // Published, because the sentence in the tab strip is about
      // this same fact and nothing else knows it. `publishAltScreen` is a no-op when the
      // bit has not moved, so the two `onBufferChange` subscriptions on this terminal
      // cannot make two announcements out of one switch.
      publishAltScreen(paneId, term.buffer.active.type === "alternate");
    });

    // Bottom-anchored, the way the design draws a pane (`design/screens/Main.html`): until
    // the buffer has filled the grid once, the rows in use sit at the bottom with the empty
    // ones above them, rather than at the top over a well of nothing.
    //
    // **An offset on `.xterm-screen` and nothing else.** The grid keeps its full size, so
    // the shell is never told a smaller one and a program that starts later gets the whole
    // pane. `top` and not a transform: this element holds the renderer's canvas, and a
    // transform on it is the second rasterising pass `TerminalSurface.tsx` forbids. xterm
    // takes mouse coordinates from this element's own box, so selection and clicks follow
    // it. The rows pushed past the bottom are the empty ones, clipped by the pane. Zero on
    // the alternate screen and once the buffer has scrolled, which is every pane that has
    // filled. Written only when the count moves, so a render that changed nothing costs a
    // comparison; the scan runs only while the buffer has not filled, over one screen.
    let anchoredBelow = -1;
    let anchoredTop = 0;
    const anchorToBottom = () => {
      const screen = term.element?.querySelector<HTMLElement>(".xterm-screen");
      if (!screen) return;
      const buf = term.buffer.active;
      let below = 0;
      if (buf.type === "normal" && buf.baseY === 0) {
        let used = buf.cursorY;
        for (let y = term.rows - 1; y > used; y--) {
          if ((buf.getLine(y)?.translateToString(true) ?? "") !== "") {
            used = y;
            break;
          }
        }
        below = Math.max(0, term.rows - 1 - used);
      }
      // Pixels, read off the screen's own height: a percentage `top` resolves to nothing
      // against `.xterm`, whose height is its content's. Compared as pixels and not as rows:
      // on a resize the row count moves before the screen's height does, and a comparison
      // of rows alone kept the stale height until the next change of count.
      // The text field lies over the pane's foot, so the rows go up by it and the shell is told no
      // other size. Not while somebody reads further up, where the rows can be scrolled to.
      // shortcut: a full screen that never scrolled keeps its first rows out of sight meanwhile.
      const foot = buf.type === "normal" && buf.viewportY === buf.baseY ? handles.foot : 0;
      const top = (below * screen.clientHeight) / term.rows - foot;
      const px = Math.max(0, top);
      const column = columnsByPane.get(paneId);
      if (below === anchoredBelow && top === anchoredTop && (!column || column.dataset.px === String(px))) return;
      anchoredBelow = below;
      anchoredTop = top;
      screen.style.position = "relative";
      screen.style.top = below === 0 && foot === 0 ? "" : `${top}px`;
      // The finished commands take the rows the grid is not using (spec 049,
      // `HistoryColumn.tsx`). Written here and never through React: this runs per render.
      if (column) {
        column.dataset.rows = String(below);
        column.dataset.px = String(px);
        column.style.height = `${px}px`;
        column.hidden = below === 0 || (foot > 0 && px === 0);
        followBottom(column);
      }
    };
    // A selection in the grid takes the one in the cards away, and a press in the cards takes
    // the grid's (`onSelectStart` below): the two cannot cross, so only one is ever copied.
    const exclusiveSelectionSub = term.onSelectionChange(() => {
      if (!term.hasSelection()) return;
      const selection = window.getSelection();
      const column = columnsByPane.get(paneId);
      if (selection?.anchorNode && column?.contains(selection.anchorNode)) selection.removeAllRanges();
    });
    const anchorRenderSub = term.onRender(anchorToBottom);
    const frameSub = term.onRender(frameDrawn);
    const anchorBufferSub = term.buffer.onBufferChange(anchorToBottom);
    const anchorResizeSub = term.onResize(anchorToBottom);
    // And when the screen itself gets its new height. xterm holds that back while a pane is
    // out of sight, so a resize there offsets by the old height, which can put the screen
    // past the bottom of the pane. xterm draws nothing it cannot see, so no render would
    // ever come to correct it, and the pane stayed blank when its tab was opened again.
    const anchorScreen = new ResizeObserver(anchorToBottom);
    const anchoredScreen = term.element?.querySelector(".xterm-screen");
    if (anchoredScreen) anchorScreen.observe(anchoredScreen);

    // Armed with the terminal rather than with the first Block, because the sentinel is only
    // evidence about the trims that happen after it is registered and a Block's own marker
    // must never be the older of the two by accident.
    watchFrontTrims(term);

    // About this pane or another's, and not acted on while this one is on its way to another
    // window: that window hears them too, and is the one that acts if the pane becomes its own.
    const onHost = <T,>(event: string, act: (payload: T) => void) =>
      api.on<T>(event, (payload) => whenHere(paneId, () => act(payload)));

    // A tmux pane has its id before it is opened, and its shell can run a command before the answer
    // to that is here (#991).
    const hostId = () =>
      handles.backendPaneId ?? (useWorkspace.getState().panes[paneId]?.tmuxCc ? paneId : null);

    const startedUnlisten = onHost<api.BlockSummary>("block://started", (block) => {
      if (handles.disposed || block.pane_id !== hostId()) return;
      // A Block formed here, which is the strongest evidence there is that something in
      // this pane marks command boundaries — stronger than any reason there was to
      // expect none, including the one `pty_spawn` left on a pane opened to run `ssh`.
      // Needed as well as `pane://integration`, because that event fires only on a
      // *change* and the builder starts in `reporting`: a pane whose far side has the
      // hook all along never sends one, and would otherwise keep the spawn's sentence
      // for the rest of the session.
      if (!isFarBlock(block)) withdrawNoBlocks(paneId);
      // The one place both pane ids are known, which is why the running registry is fed
      // from here rather than from App: `block.pane_id` is the id the *backend* made in
      // `pty_spawn`, and the store keys panes by the id the UI made before the shell
      // existed. A registry keyed by the wrong one marks no tab and lists no row.
      //
      // Outside the write callback below, because the registry does not care where the
      // command landed on screen — only that it started, which is now.
      noteBlockStarted(paneId, block.id, block.command);
      // Inside a write callback, not immediately. `term.write` is buffered, so at the moment
      // this event arrives the bytes carrying this command's own `133;C` may already be
      // queued and unparsed, and answering here would hold an event whose mark is one line
      // of the same chunk away. The ordinal would still pair them; what the callback buys is
      // that the ordinary case stays the ordinary case, with the row already recorded.
      term.write("", () => {
        if (handles.disposed) return;
        const met = eventArrived(handles.startPairing, block);
        if (!met.met) {
          // Held until its `133;C` is parsed, and bounded because holding events is memory in
          // exactly the way holding rows is. See `MAX_UNPAIRED_BLOCK_STARTS`.
          const released = releaseUnpaired(handles.startPairing);
          if (released > 0) reportPairingBacklog(released, "start-events");
          return;
        }
        notePairingSettled();
        drawBlockStart(block, met.row, met.ordinal);
      });
    });

    /**
     * Draw a Block on the row its own `133;C` marked, now that both halves are here.
     *
     * Called from whichever half arrives second, so it runs from a write callback when the
     * event is last and from inside the parser handler when the mark is. Nothing in it reads
     * the cursor, and a Block with no row observed draws nothing at all: a gap a reader can
     * see is the better of the two answers, and the other one is a header over the rows of
     * whatever ran while the two channels were apart.
     *
     * `ordinal` is which command this is, and it is what tells the end channel where to send
     * this Block's finish event. It is also read here, because a Block whose own end mark has
     * *already* been parsed must not be opened as a running card: see `openCardForStart`.
     */
    function drawBlockStart(
      block: api.BlockSummary,
      at: MarkedRow | null,
      ordinal: number,
    ): void {
      if (handles.disposed) return;
      // The card for this command, if it has been released already, takes its record now.
      handles.history.bind(ordinal, block);
      // Which command this Block is, recorded before anything is judged: a Block with no row
      // still has an ordinal, and a finish event routed through it then finds no card and
      // draws nothing, which is the answer. Without it that finish waits for the life of the
      // pane in `awaitingStart`.
      noteBlockOrdinal(block.id, ordinal);
      if (!at || at.marker.isDisposed || at.marker.line < 0) {
        at?.marker.dispose();
        releaseWaitingFinish(block.id);
        return;
      }
      const marker = at.marker;
      // Which buffer this marker lives on, taken from whoever registered it rather than from
      // what is on screen now. `recordBlockStartRow` observed it at the mark, which is the
      // instant it is true, and by here the marker may be dead and reports nothing about
      // where it lived.
      //
      // Reading the active buffer instead is the defect this replaces, and it cost a card
      // rather than misplacing one: for `vim file` the row is marked a few milliseconds
      // before the program takes the grid, so a normal-buffer marker was recorded as the
      // program's own, the eventual scrollback trim of that row was read as a full-screen
      // program exiting, and the card was disposed instead of re-anchored.
      const onNormalBuffer = at.onNormalBuffer;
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
      // The same marker, read a second way. `handles.marks` is the navigation index
      // that Command-Up and Command-Down walk and `lib/blocknav` reads; the card
      // registry is keyed by Block id and knows about status and rows.
      // Kept apart rather than merged, so a change to how a Block is drawn cannot take the
      // chord's index with it.
      openCardForStart(block, marker, onNormalBuffer, ordinal);
      // Last, because a finish event already waiting for this Block closes the card the lines
      // above have just opened.
      releaseWaitingFinish(block.id);
    }

    /**
     * Open the card for a Block whose start row is known, running or already ended.
     *
     * **A card is only opened as a *running* one while this command's end mark has not been
     * read.** `sealCard` picks the newest running card with no end, which is the rule that
     * stops a delayed finish event growing a card over the next command; a card opened after
     * its own `133;D` has gone past is exactly that newest card, so the *next* command's
     * `133;D` seals it across every row in between and `closeCard` then keeps them. It needs
     * only a start event running a little late, which a burst produces.
     *
     * So a start that arrives behind its own end is settled here rather than left to grow. If
     * the end row is still held, the card opens and is sealed at it in the same breath, which
     * is where it was always going to stop. If it is not, this command's end was let go of at
     * the bound and nothing left can say where the Block stopped, so no card is drawn at all.
     */
    function openCardForStart(
      block: api.BlockSummary,
      marker: IMarker,
      onNormalBuffer: boolean,
      ordinal: number,
    ): void {
      const ended = ordinal < handles.ends.marked;
      const held = handles.ends.rows.get(ordinal);
      const endLine =
        held && held.onNormalBuffer && !held.marker.isDisposed && held.marker.line >= 0
          ? held.marker.line
          : null;
      if (ended && endLine === null) return;
      openCard(term, block.id, marker, {
        command: block.command,
        // The one thing the payload says about who ran it. See `CardMeta.agent`.
        agent: block.thread_id !== null,
        // The role behind the Thread that ran this, or null. R5: a role is drawn only
        // where one is known, and a shell command you typed has none.
        role: blockRole(block.thread_id),
        onNormalBuffer,
      });
      if (ended && endLine !== null) sealCard(term, endLine);
    }

    /** The role behind a Thread, in the header's own vocabulary, or null. */
    function blockRole(threadId: string | null): BlockRole | null {
      if (threadId === null) return null;
      const role = useWorkspace.getState().threads[threadId]?.role ?? null;
      if (role === null) return null;
      // The record's own glyph, never one read off the id; none draws the word alone.
      return { icon: role.glyph, colour: role.colour, label: roleLabel(role) };
    }

    /**
     * Remember which command a Block is, and let a finish event that was waiting for it go.
     *
     * The one hop the end channel is routed through. Bounded at the 500 the per-Block
     * collections around it carry, and for the same reason: a Block that starts and never
     * reports an end leaves an entry.
     */
    function noteBlockOrdinal(blockId: string, ordinal: number): void {
      handles.ends.ordinalOf.set(blockId, ordinal);
      for (const oldest of handles.ends.ordinalOf.keys()) {
        if (handles.ends.ordinalOf.size <= 500) break;
        handles.ends.ordinalOf.delete(oldest);
      }
    }

    /**
     * A Block now has an ordinal, so a finish event that was waiting on one can go.
     *
     * Separate from recording it, and always called *after* the start has been drawn: a
     * finish released into a card that has not been opened yet closes nothing and the card
     * is then left running for good.
     */
    function releaseWaitingFinish(blockId: string): void {
      const waiting = handles.ends.awaitingStart.get(blockId);
      if (!waiting) return;
      handles.ends.awaitingStart.delete(blockId);
      routeBlockFinish(waiting);
    }

    /**
     * Send one finish event to the end mark of its own command, or hold it until it can be.
     *
     * Never by arrival order. `block://finished` is emitted from a detached thread per Block,
     * so two of them race each other; the Block id it carries is the only thing about it that
     * says which command ended. See `EndChannel`.
     */
    function routeBlockFinish(block: api.BlockSummary): void {
      const ordinal = handles.ends.ordinalOf.get(block.id);
      if (ordinal === undefined) {
        // This Block's `block://started` has not met its own `133;C` yet, so nothing here
        // knows which command it is. It waits, and if that start never pairs it is never
        // drawn: the bound below, a supervisor's replay and the pane's own teardown each
        // discard it where it sits, and none of them lets it take a substitute end. A Block
        // the start channel released at *its* bound is the ordinary way in.
        handles.ends.awaitingStart.set(block.id, block);
        const released = releaseUnpairedEnds(handles.ends);
        if (released > 0) reportPairingBacklog(released, "end-events");
        return;
      }
      if (ordinal >= handles.ends.marked) {
        handles.ends.awaitingRow.set(ordinal, block);
        const released = releaseUnpairedEnds(handles.ends);
        if (released > 0) reportPairingBacklog(released, "end-events");
        return;
      }
      // The mark has been read. A row against it is this Block's last row; none is the
      // answer every way of losing one gives, and they are all the same answer here.
      const row = handles.ends.rows.get(ordinal) ?? null;
      handles.ends.rows.delete(ordinal);
      handles.ends.awaitingRow.delete(ordinal);
      handles.ends.ordinalOf.delete(block.id);
      notePairingSettled();
      drawBlockFinish(block, row);
    }

    /**
     * The shell reported how a command in *this* pane went.
     *
     * `App.tsx` subscribes to the same event for the store's registry, and this is a
     * second listener rather than a route through it, for the reason the `block://started`
     * handler above gives: the card is held against a marker inside this terminal, and
     * only the component knows both pane ids. The filter is the backend's id, which is
     * what the payload carries.
     */
    const finishedUnlisten = onHost<api.BlockSummary>("block://finished", (block) => {
      if (handles.disposed || block.pane_id !== hostId()) return;
      if (finishRead.delete(block.id)) return;
      // The window's own list hears the event at once, and this pane can hear it later, after the
      // start it was kept back with: a pane that stayed after a move that failed (#980).
      const { runningBlocks, noteBlockFinished } = useWorkspace.getState();
      if (runningBlocks[block.id]) noteBlockFinished(block.id, block.status);
      // Inside a write callback for the reason the start event's answer is: `term.write` is
      // buffered, so at the moment this event arrives the shell's own end mark may already be
      // queued and unparsed, and this Block would be held for a mark a few bytes away.
      //
      // Routed by the Block id it carries and never by its arrival, because these events race
      // each other: the backend writes each finished Block to SQLite on a detached thread and
      // emits from inside it, so the one that wrote faster arrives first. A Block
      // `on_session_end` closed writes no end mark at all, so its event waits for the life of
      // the pane and its card is never closed: it keeps the rows it has and its header keeps
      // saying the command is running, because nothing in this pane observed it stop.
      term.write("", () => {
        if (handles.disposed) return;
        routeBlockFinish(block);
      });
    });

    /**
     * Close a Block on the row its own `133;D` marked, now that both halves are here.
     *
     * A row on the alternate buffer and a row whose marker has died are the same answer as
     * no row at all: this pane observed no end it may measure a card to. The card keeps the
     * rows the shell's own mark already sealed it at and stops growing.
     *
     * The ordinal this Block was routed on has already been spent by `routeBlockFinish`,
     * one level above every return below. That is deliberate and it is the whole of a class
     * of defect: a draw that returned before taking it would leave the end channel one behind
     * for the life of the pane and hand every later Block the previous command's end row.
     * `spends_the_end_mark_of_a_cleared_block_that_is_drawn_no_card` holds it.
     */
    function drawBlockFinish(block: api.BlockSummary, at: MarkedRow | null): void {
      if (handles.disposed) return;
      handles.history.finish(block);
      const marker =
        at && at.onNormalBuffer && !at.marker.isDisposed && at.marker.line >= 0
          ? at.marker
          : null;
      if (at && !marker && !at.marker.isDisposed) at.marker.dispose();
      // `closeCard` takes the marker from here, including when there is no card left to
      // give it to.
      closeCard(block.id, block.status, block.duration_ms, marker, block.exit_code);
    }

    /**
     * Paths on the rows that are on screen, re-read when the screen changes.
     *
     * `onRender` rather than a timer, so the work happens in the same frame the rows
     * moved in and not at all in a frame where nothing did: `refreshPaths` is a no-op for
     * a viewport that has not moved.
     */
    // ------------------------------------------------------ inline suggestions
    //
    // #567. Drawn as an element over the grid rather than written into it: the text is not
    // the shell's until the accept key types it, and an element is the one thing that can be
    // on screen without reaching the PTY. Not React state, for the reason scrollback is not.
    const ghost = document.createElement("span");
    ghost.dataset.inlineSuggestion = "";
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, {
      position: "absolute",
      pointerEvents: "none",
      whiteSpace: "pre",
      color: "var(--terminal-muted)",
      zIndex: "5",
    });
    const refreshSuggestion = () => {
      handles.suggestion = suggestionFor(paneId, handles, term);
      // Nor does it draw a covered value, or type one nobody was shown (#981).
      const { suggestion } = handles;
      if (suggestion && holdsCopy(suggestion.line + suggestion.rest)) handles.suggestion = null;
      const rest = handles.suggestion?.rest;
      const screen = term.element?.querySelector<HTMLElement>(".xterm-screen");
      if (!rest || !screen) {
        ghost.remove();
        return;
      }
      const rect = screen.getBoundingClientRect();
      const cellWidth = rect.width / term.cols;
      const cellHeight = rect.height / term.rows;
      const buffer = term.buffer.active;
      ghost.textContent = rest;
      Object.assign(ghost.style, {
        left: `${buffer.cursorX * cellWidth}px`,
        top: `${buffer.cursorY * cellHeight}px`,
        height: `${cellHeight}px`,
        lineHeight: `${cellHeight}px`,
        fontFamily: term.options.fontFamily ?? "",
        fontSize: `${term.options.fontSize}px`,
      });
      if (ghost.parentElement !== screen) screen.appendChild(ghost);
    };

    const pathSub = term.onRender(() => {
      if (handles.disposed) return;
      handles.field.drawn();
      refreshPaths(term);
      refreshSuggestion();
      handles.typedMenu.refresh();
      handles.colours.refresh();
      handles.cover.refresh();
    });

    // Fires immediately before every `onData` that xterm attributes to the user, and not
    // at all for the answers it writes back on a program's behalf. `Handles.userInput`
    // holds the whole argument, including what happens if a future xterm has no such
    // event.
    const userInputSub = userInputEvent(term)?.(() => {
      handles.userInput = true;
    });

    // The one place input becomes bytes for this shell — typing, IME composition, a paste
    // xterm has framed, a mouse report, and the text `writeToPane` hands the terminal. All
    // of it goes to this pane's own PTY. Only what the user typed here fans out, which is
    // what the rail's sentence has always claimed and what `broadcastWrite` now delivers.
    // Nothing is written back into any terminal: the echo on screen is each shell's own,
    // as it is when you type there.
    const dataSub = term.onData((data) => {
      // Read and cleared together: one `triggerDataEvent` is one answer, and a flag left
      // standing would make the next reply look like something somebody typed.
      const byUser = handles.userInput;
      // Text that no key brought, a paste for one, is after a Tab that is still waiting.
      handles.tab.release();
      const typed = byUser && !handles.pointerGesture;
      handles.userInput = false;
      // xterm answers a question wherever it reads one, and a replay is full of questions
      // that were answered when they were asked. Sent on, the answer is typing at a prompt.
      const taking = handles.takingBack;
      if (taking && !taking.parsed && !byUser) return;
      // The pane is drawing an approval, and the card takes no focus: a Return typed here
      // would answer the agent's own prompt or run a line in the shell. Typing is refused
      // until the request is answered, and the card says so.
      if (typed && paneHoldsApproval(useWorkspace.getState(), paneId)) return;
      // A line from the text field is on its way to this shell, and a key now would join it (#1032).
      if (byUser && handles.field.sending) return;
      if (typed) handles.field.key();
      // The line at this prompt has been handed over; what the row holds now may be a program's.
      if (handles.prompt && /[\r\n]/.test(data)) handles.prompt.entered = true;
      if (handles.prompt && typed) handles.prompt.typed = true;
      if (byUser) handles.guesses.typed(data);
      const bytes = new TextEncoder().encode(data);
      // Kept for the session that is on its way back. Not fanned out yet either: this may
      // be a password, and the answer is what says so.
      if (taking && !taking.answered) {
        taking.held.push({ bytes, typed });
        return;
      }
      const target = writableBackendId(handles);
      if (target) {
        void api.ptyWrite(target, bytes);
      } else if (typed) {
        handles.earlyInput?.push(bytes);
      }
      // Not from a pane that is only arriving: whether it reads a password is not known here yet.
      if (typed && !handles.provisional) broadcastWrite(paneId, bytes);
    });

    // Binary data from some paste and mouse paths must not be UTF-8 encoded. It never
    // fans out: in xterm 5.5 the only thing that triggers a binary event is
    // `CoreMouseService`, and a mouse report names a cell in this pane's grid.
    const binarySub = term.onBinary((data) => {
      const bytes = new Uint8Array(data.length);
      for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i) & 0xff;
      const target = writableBackendId(handles);
      if (target) {
        void api.ptyWrite(target, bytes);
      }
    });

    const resizeSub = term.onResize(({ cols, rows }) => {
      const target = writableBackendId(handles);
      // A held grid is tmux's own, and what the pane has room for is told in `safeFit`.
      if (target && !handles.held) void api.ptyResize(target, cols, rows);
      // A reflow moves text between rows and a path span's `x` and `width` are cell
      // counts that are not re-derived, so every one of them is dropped here and the next
      // frame's `onRender` reads the new line text. A running card's ground is registered per
      // row at the old width, so it is filled again.
      disposePathsOn(term);
      retintCards(term);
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
    const cwdUnlisten = onHost<{ paneId: string; cwd: string; host: string | null }>(
      "pane://cwd",
      (payload) => {
        if (payload.host) return;
        // A shell can report before the spawn that names it has answered. Kept by the id it
        // came with, because every pane's reports arrive here.
        earlyCwds?.set(payload.paneId, payload.cwd);
        if (payload.paneId === hostId()) setPaneCwd(paneId, payload.cwd);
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
    const integrationChanged = (payload: api.PaneIntegrationEvent) => {
      if (payload.state === "reporting") {
        // A mark arrived from a shell that is actually running, which is evidence and
        // outranks every reason there was to expect none. The builder only sends this
        // once every mark it was missing has come back, so both sentences go.
        withdrawNoBlocks(paneId);
        withdrawUnplacedBlocks(paneId);
        return;
      }

      // This pane's own shell, half-quiet. Two absences, mutually exclusive, and each
      // withdraws the other: a prompt that has lost its command marks as well is no
      // longer forming the Blocks the first sentence says it cannot draw.
      if (payload.state === "partial") {
        const sentence = missingMarkSentence(payload.missing);
        if (payload.missing === "prompt_end") {
          withdrawNoBlocks(paneId);
          handles.unplacedBlocksReason = sentence;
          setPaneUnplacedBlocks(paneId, sentence);
        } else {
          withdrawUnplacedBlocks(paneId);
          handles.noBlocksReason = sentence;
          setPaneNoBlocks(paneId, sentence);
        }
        // Raised on the rail whatever this pane was opened as, and this is the one
        // place that differs from `unreported` below. The withheld case there is a
        // pane the user opened *to* run a handoff, where losing the marks is what
        // they asked for; nobody opens a pane in order to have its prompt stop
        // marking where it ends. `pushNotice` drops a repeat, so a pane that
        // re-enters this state does not stack a second line.
        pushNotice(sentence);
        return;
      }

      if (payload.state === "unsigned" || payload.state === "secret_printed") {
        // The line that said no marks were arriving goes: they are, and are not believed.
        withdrawNoBlocks(paneId);
        withdrawUnplacedBlocks(paneId);
        handles.noBlocksReason = unbelievedSentence(payload.state);
        setPaneNoBlocks(paneId, handles.noBlocksReason);
        // Withheld as a notice from a pane opened to run `ssh`, for the reason below.
        const openedOn = useWorkspace.getState().panes[paneId]?.program ?? program;
        if (!openedOn || payload.state === "secret_printed") pushNotice(handles.noBlocksReason);
        return;
      }

      if (payload.state === "set_up") {
        // Cards are drawn, so that they are not goes. What they are worth is the header's to say.
        withdrawNoBlocks(paneId);
        withdrawUnplacedBlocks(paneId);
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
      // not. The rail still says it either way.
      // Read now rather than closed over: a pane's program is settled before its
      // first byte, but this handler outlives the spawn that set it.
      // Nor is a shell that a tmux already had (#991).
      const pane = useWorkspace.getState().panes[paneId];
      if (!(pane?.program ?? program) && !pane?.tmuxCc) pushNotice(handles.noBlocksReason);
    };
    const integrationUnlisten = onHost<api.PaneIntegrationEvent>(
      "pane://integration",
      (payload) => {
        const taking = handles.takingBack;
        // Kept for a session on its way back: the event can overtake the attach's answer.
        if (taking?.sessionId === payload.paneId) taking.integration.push(payload);
        else if (!handles.disposed && payload.paneId === hostId()) integrationChanged(payload);
      },
    );

    // The program in this pane naming itself, through OSC 0 or OSC 2.
    //
    // Here for the reason spelled out above `pane://cwd`, which is the only reason:
    // the payload names the pane by the backend's id and the store keys panes by the
    // UI's, and this component is the one place that holds both. Already de-duplicated
    // by the Block builder, so this fires on a real change rather than on every prompt.
    const titleUnlisten = onHost<{ paneId: string; title: string }>(
      "pane://title",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId) return;
        setPaneTitle(paneId, payload.title);
      },
    );

    // The program in this pane stating its own progress, through OSC 9;4.
    //
    // Here for the reason spelled out above `pane://cwd`, which is the only reason:
    // the payload names the pane by the backend's id and the store keys panes by
    // the UI's, and this component is the one place that holds both. `clear` is the
    // program withdrawing its claim, so it lands as removal rather than as a state.
    const progressUnlisten = onHost<api.PaneProgressEvent>("pane://progress", (payload) => {
      if (payload.paneId !== handles.backendPaneId) return;
      setPaneProgress(paneId, payload.progress.state === "clear" ? null : payload.progress);
    });

    // The program in this pane stating its own status, through OSC 7501. Here for the
    // reason the progress listener is: this component holds both pane ids.
    const programStatusUnlisten = onHost<api.PaneProgramStatusEvent>(
      "pane://program-status",
      (payload) => {
        if (payload.paneId !== handles.backendPaneId) return;
        applyProgramStatusChange(paneId, payload.change);
      },
    );
    const agentPausedUnlisten = onHost<api.PaneAgentPausedEvent>("pane://agent-paused", (payload) => {
      if (payload.paneId === handles.backendPaneId) setPaneAgentPaused(paneId, payload.paused);
    });

    /**
     * When the stored command is offered if the shell reports no prompt first.
     *
     * Started here, with the terminal, rather than when the spawn answers: the wait the
     * user experiences begins when the pane appears.
     */
    let promptWait: ReturnType<typeof setTimeout> | null =
      useWorkspace.getState().panes[paneId]?.pendingCommand
        ? setTimeout(() => {
            promptWait = null;
            offerStoredCommand();
          }, PROMPT_WAIT_MS)
        : null;

    /**
     * Let go of every unpaired command start and end, counting included.
     *
     * A supervisor's replay is the one discontinuity where the counting is worth nothing:
     * the marks in those bytes were read by the backend the first time round and no event
     * is coming for any of them, so a count kept here would be a debt nothing will ever pay.
     *
     * Both ordinals are moved to the higher of the two rather than to zero, which is what
     * makes this a realignment rather than a reset. Whichever channel had counted more is
     * the one that has seen the commands the other is about to stop hearing about, and the
     * next real command after the replay is the next ordinal on both.
     */
    function forgetBlockStarts(): void {
      const starts = handles.startPairing;
      for (const row of starts.rows.values()) row.marker.dispose();
      starts.rows.clear();
      starts.events.clear();
      const resumeAt = Math.max(starts.marked, starts.evented);
      starts.marked = resumeAt;
      starts.evented = resumeAt;
      // The end channel has no arrival count to realign, only marks and the Blocks routed
      // through them. The replay's marks are read here and no event is coming for any of
      // them, so what they left goes; `ordinalOf` goes with it, because an ordinal is a claim
      // about a mark this pane is about to stop knowing anything about.
      const ends = handles.ends;
      for (const row of ends.rows.values()) row.marker.dispose();
      ends.rows.clear();
      ends.awaitingRow.clear();
      ends.awaitingStart.clear();
      ends.ordinalOf.clear();
      // **Its counter moves to the same ordinal the starts resume at, and leaving it where it
      // was is a defect that reached the tree.** The two counters name the same command, so
      // they have to resume together. A replay that ends *inside* a command carries a `133;C`
      // with no `133;D` behind it, which puts the starts one ahead of the ends; clearing
      // `markedCommandOpen` below then means no later mark ever closes that command, so the
      // gap never shuts. The next live command took start ordinal 1 and end ordinal 0, its
      // finish waited for the command after it and consumed that row, and the first card
      // reported four rows where it had two, for the rest of the session.
      ends.marked = resumeAt;
      handles.markedCommandOpen = false;
      handles.pairingReported = false;
    }

    /**
     * Say once that a channel ran past the bound, and what a reader may see because of it.
     *
     * The release itself is `releaseUnpaired`'s and happens every time the bound is crossed,
     * because that is the memory bound; the line is written once per failure. See
     * `Handles.pairingReported`.
     */
    function reportPairingBacklog(
      unpaired: number,
      direction: "start-marks" | "start-events" | "end-marks" | "end-events",
    ): void {
      if (handles.pairingReported) return;
      handles.pairingReported = true;
      noteLogLine(lineFromPairingReset(paneId, unpaired, direction, new Date().toISOString()));
    }

    /**
     * Both channels have counted the same number of commands, so the next failure is a new
     * one to report.
     *
     * Equal counts is the whole test on the start channel, and it is exact rather than a
     * proxy: `rows` only holds ordinals at or above `evented` and `events` only holds
     * ordinals at or above `marked`, so a channel that has counted alike is holding nothing.
     * The end channel has no arrival count to compare, so it is asked directly what it is
     * still holding, and `ordinalOf` is not part of the question: a running command has an
     * entry there and is owed nothing.
     */
    function notePairingSettled(): void {
      if (!handles.pairingReported) return;
      if (handles.startPairing.marked !== handles.startPairing.evented) return;
      const ends = handles.ends;
      if (ends.rows.size > 0 || ends.awaitingRow.size > 0 || ends.awaitingStart.size > 0) return;
      handles.pairingReported = false;
    }

    /**
     * A marker on the row this pane's shell last finished a prompt on, or null.
     *
     * Its own marker rather than `handles.prompt`'s, because that one is disposed and
     * replaced by the next prompt's `B`, and for a command that finishes inside one PTY
     * read that next prompt is in the same chunk as the mark asking for this. Two markers
     * on the row is what that costs, and they answer different questions: one is where
     * typing began, the other is where a Block begins.
     */
    function promptRowMarker(): IMarker | null {
      const prompt = handles.prompt;
      if (!prompt || prompt.marker.isDisposed) return null;
      const line = prompt.marker.line;
      if (line < 0) return null;
      const buffer = term.buffer.active;
      // `registerMarker` counts from the terminal's own cursor rather than from the top
      // of the buffer, so the offset is the distance between the two. The same arithmetic
      // the vi-mode cursor and `blockcards`'s `markerAt` do, and the same reason: there
      // is no API that takes a line.
      return term.registerMarker(line - (buffer.baseY + buffer.cursorY)) ?? null;
    }

    /**
     * Open a position for this command start, on the row its prompt was drawn on.
     *
     * Called from the `133;C` arm below, where the shell says it is handing off to a
     * command. The row is the one `B` left its marker on and not the row the cursor is on
     * here: by `C` the command line has been echoed and the cursor has moved under it.
     *
     * A `C` with no prompt behind it opens a position with no row, and is counted all the
     * same. The row is not guessed from the cursor, which is one row under the command line
     * only if the echo arrived in this chunk, and a guessed row is not one a header may be
     * drawn over; but the *command* is counted, because the ordinal is the pairing.
     */
    function recordBlockStartRow(): void {
      // One Block per prompt, spent here rather than read back later. The shell draws one
      // prompt per command, so a second `133;C` with no `133;B` between them is a second
      // command with no prompt row of its own, and a marker registered for it would put two
      // Blocks on one command's row. See `Handles.blockOpenedOnPrompt`.
      const prompt = handles.prompt;
      const spendable = prompt && handles.blockOpenedOnPrompt !== prompt ? prompt : null;
      const marker = spendable ? promptRowMarker() : null;
      if (marker) handles.blockOpenedOnPrompt = spendable;
      // The buffer that row is in, observed here because this is the instant it is true and
      // the marker cannot be asked afterwards. Usually the normal buffer, since this is the
      // shell handing off at its own prompt, and the alternate one when a program exited
      // without restoring the screen and the shell has been drawing its prompt on the grid
      // that program claimed. See `MarkedRow` for what reads it.
      const row: MarkedRow | null = marker
        ? { marker, onNormalBuffer: term.buffer.active.type === "normal" }
        : null;
      // A trimmed row is unavailable and its ordinal is still counted, which is the whole of
      // why nothing has to be left behind in its place. The ordinal is read before the
      // rendezvous rather than searched for afterwards, because a scrollback trim disposes
      // many markers at once and a scan per marker is the bound's size of work each time.
      const ordinal = handles.startPairing.marked;
      marker?.onDispose(() => handles.startPairing.rows.delete(ordinal));
      const waiting = markArrived(handles.startPairing, row);
      // Before the branch, because a mark can be what brings the two counts level again even
      // when it meets nothing: the last mark owed to a released event is one of those.
      notePairingSettled();
      if (waiting) {
        // Drawn from inside the parser handler rather than from a write callback, because the
        // rest of this same chunk can decide what happens to the card: a `133;D` a few bytes
        // on is this Block's end mark and seals it.
        drawBlockStart(waiting, row, ordinal);
        return;
      }
      const released = releaseUnpaired(handles.startPairing);
      if (released > 0) reportPairingBacklog(released, "start-marks");
    }

    /**
     * Close the position for this command end, on the row the shell marked it on.
     *
     * Called from the three arms of the OSC handler that `builder.rs` finishes a command
     * on. The row is the cursor's, which is where the mark sits: the shell writes it after
     * the command's last line and before it draws the next prompt, so the row is the last
     * one of this Block and, for a command whose output ended in a newline, the row the
     * next prompt is about to be drawn on. Reading the cursor *here* is reading the byte
     * stream, because a parser handler is called where the sequence sits; it is the reading
     * at event time, a transport later, that this design has nothing left of.
     *
     * A mark whose row could not be registered is counted with no row, for the reason
     * `recordBlockStartRow` counts one: the ordinal is what a Block is routed to, and the nth
     * end mark belongs to the nth command whatever it managed to record.
     */
    function recordBlockEndRow(): void {
      // The row above the mark's own whenever the shell was at the start of a fresh one,
      // which is what a command whose output ended in a newline leaves. That row is where
      // the next prompt is about to be drawn rather than a row this Block wrote, and a card
      // that took it copied the next command's prompt and echo into its own body and
      // painted its accent bar down over them.
      const buffer = term.buffer.active;
      const back = buffer.cursorX === 0 ? 1 : 0;
      const marker =
        buffer.baseY + buffer.cursorY - back >= 0 ? term.registerMarker(-back) : null;
      const row: MarkedRow | null = marker
        ? { marker, onNormalBuffer: buffer.type === "normal" }
        : null;
      // Which command this end belongs to. The marks are in stream order and there is one end
      // per start, which `Handles.markedCommandOpen` mirrors from `builder.rs`, so the nth end
      // mark is the nth command's. Read before anything else for the reason
      // `recordBlockStartRow` reads its own there: a trim disposes many markers at once.
      const ordinal = handles.ends.marked;
      handles.ends.marked += 1;
      marker?.onDispose(() => handles.ends.rows.delete(ordinal));
      // The card that is open right now stops growing here, rather than at whatever the
      // finish event finds. Between the mark and the event a frame would otherwise extend
      // this Block over the rows of the command after it, and the shell has already said
      // where it stops. Its own marker, because the position's belongs to the position: two
      // markers on a row is what `promptRowMarker` already pays for the same separation.
      //
      // Before the bound below and not after it, which is what makes a card at a crossing cost
      // nothing: sealed, it is off the grower's list and is no longer the newest card with no
      // end, so neither of the two things that used to happen to it can. Its finish event then
      // arrives with no row and keeps the rows the shell's own mark gave it.
      //
      // `sealCard` answers false when this command's card is not open yet, which is a start
      // event still crossing. That card is opened later by `openCardForStart`, which is where
      // the same rule is applied from the other side.
      if (marker) sealCard(term, marker.line);
      const waiting = handles.ends.awaitingRow.get(ordinal);
      if (waiting) {
        handles.ends.awaitingRow.delete(ordinal);
        handles.ends.ordinalOf.delete(waiting.id);
        notePairingSettled();
        drawBlockFinish(waiting, row);
        return;
      }
      if (row) handles.ends.rows.set(ordinal, row);
      notePairingSettled();
      const released = releaseUnpairedEnds(handles.ends);
      if (released > 0) reportPairingBacklog(released, "end-marks");
    }

    // The shell in this pane finishing a prompt and then handing off to a command,
    // through its own OSC 133;B and 133;C.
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
      // False, always, on every arm below: these are observations, and returning true
      // would tell xterm the sequence has been consumed and stop anything else from ever
      // seeing it.
      if (handles.disposed) return false;
      // The bytes alone do not say who wrote a mark, and anything that prints can write one
      // (#161). The host checks each and names the ones that count before it sends them.
      if (!takeSignedMark(handles, data)) return false;
      // `C` says a command line has been accepted and is about to run, which is the mark
      // `block-engine` opens a Block on. Read here rather than when `block://started`
      // arrives, for the reason the prompt column is: the event crosses a different
      // transport, and for a command whose prompt, echo, output and next prompt arrive in
      // one PTY read it arrives after all of them, so the Block's own row is gone by then.
      //
      // The first character and not the whole payload, which is the rule `parse_osc133`
      // in `terminal-core` reads this same mark by: `C` may carry fields after it. The
      // queue pairs one entry to one event, so a reader that disagreed with the backend
      // about what a command start is would put the pairing out by one for good.
      if (data.startsWith("C")) {
        // An execute mark with a command already open ends that command as well as starting
        // this one, which is what `builder.rs`'s `start_command` does before it opens the
        // next Block. Counted first, so the two queues stay in the order the builder emits.
        if (handles.markedCommandOpen) recordBlockEndRow();
        // The ordinal the start channel is about to give this command, which is what the
        // card is matched to its record by when `block://started` pairs.
        handles.colours.ran();
        handles.field.started();
        handles.history.commandStart(handles.startPairing.marked);
        recordBlockStartRow();
        handles.markedCommandOpen = true;
        return false;
      }
      // `D` says the command has finished and says where: the row the shell was standing on
      // when it wrote the mark. Read here rather than when `block://finished` arrives, for
      // the reason the start row is read here, and it is the same reason twice over: the
      // event crosses a different transport and is emitted from a detached persistence
      // thread, so it can land after the next command's output.
      if (data.startsWith("D")) {
        if (handles.markedCommandOpen) {
          recordBlockEndRow();
          handles.history.commandEnd();
        }
        handles.markedCommandOpen = false;
        return false;
      }
      // A prompt mark with a command still open is the builder closing that command as
      // Unknown, which is a `block://finished` like any other and needs its row counted or
      // the next Block's end would answer for it.
      if (data.startsWith("A")) {
        if (handles.markedCommandOpen) recordBlockEndRow();
        handles.markedCommandOpen = false;
        // The release (spec 049): every row above this prompt goes into cards, then the grid
        // is cleared, here, before the bytes after the mark are parsed. After the end row
        // above is recorded, so the end channel counts this command whatever the clear does
        // to its marker. A promise while a large release reads in slices: xterm holds the
        // parser on it, so nothing after the mark lands until the cards hold the rows.
        return handles.history.promptStart();
      }
      // `B` and nothing else, by the same first-character rule the arms above use and for
      // the same reason: the readers of these marks must not disagree about what one is.
      // `A` is where a prompt *begins*, and for zsh the gap between the two is where ZLE
      // flushes typed input, so a column taken on `A` names a place the shell is still
      // writing to; it is read above for the command it may be ending and never for this.
      if (!data.startsWith("B")) return false;
      // The previous prompt has been submitted; its marker would pin a row in
      // scrollback for something nothing reads.
      handles.prompt?.marker.dispose();
      handles.prompt = null;
      // The prompt a Block was opened on goes with the prompt itself: what the record says
      // is "this one is spent", and there is no longer a this one.
      handles.blockOpenedOnPrompt = null;
      const marker = term.registerMarker(0);
      if (!marker) return false;
      const far = data.includes(";far=");
      const at: NonNullable<Handles["prompt"]> = { marker, col: term.buffer.active.cursorX, far };
      handles.prompt = at;
      // xterm disposes a marker when its row is trimmed out of scrollback. Clearing
      // the reference is what turns that into `currentLine` answering null rather
      // than reading `line === -1`.
      marker.onDispose(() => {
        if (handles.prompt === at) handles.prompt = null;
      });
      if (far) return false;
      handles.field.prompt();
      offerStoredCommand();
      // The command that just ran is history now, so the next suggestion can offer it.
      loadSuggestionHistory(true);
      return false;
    });

    const aliasHandler = term.parser.registerOscHandler(7373, (data) => {
      if (!handles.disposed && takeSignedMark(handles, `7373;${data}`)) {
        handles.aliases = aliasesIn(data) ?? handles.aliases;
        // Said at the prompt it was pressed at, not before the next: another is in place of it.
        if (handles.expandedAt === handles.prompt && atItsPrompt(handles)) {
          useWorkspace.getState().pushNotice(t("aliasOffer.gone"));
        }
        handles.expandedAt = null;
      }
      return false;
    });

    /**
     * A command a launch configuration saved with this pane, offered rather than typed.
     *
     * It used to be typed, without Return, on the first OSC 133;B, and nothing in the byte
     * stream proves the shell wrote that mark: a motd catted by `.zshrc` before `ssh-add`
     * asks for a passphrase can carry one, and nushell's title can (#317). A per-spawn key
     * the hook writes into its own mark was reviewed twice and still lost to a prompt
     * expanded during startup and to input reaching the PTY from writers this window
     * cannot see (`specs/fix-terminal-and-approvals/review-round2.md`). So the mark only
     * says when to offer it: the person, who can see what is asking, chooses to type it.
     *
     * Cleared from the record before the offer, so a second prompt cannot offer it twice.
     */
    function offerStoredCommand() {
      const stored = useWorkspace.getState().panes[paneId]?.pendingCommand;
      if (!stored || handles.disposed) return;
      if (promptWait !== null) {
        clearTimeout(promptWait);
        promptWait = null;
      }
      const state = useWorkspace.getState();
      state.clearPendingCommand(paneId);
      const title = state.panes[paneId]?.title ?? paneId;
      const pane = state.panes[paneId];
      const says = (vars?: { title: string; command: string }) =>
        pane?.heldCommand && stored === heldCommandLine(pane.heldCommand)
          ? t("app.toast.heldCommand", vars)
          : pane?.restoredAgent
            ? t(pane.restoredAgent.runtimeId === "codex" ? "app.toast.resumeCodex" : "app.toast.resumeAgent", vars)
            : t("app.toast.storedCommand", vars);
      handles.offer = state.pushToast({
        // The person is asked to judge a command, so it is not taken away unread (#429).
        stays: true,
        text: says({ title, command: stored }),
        // What the person consents to by pressing Type it, so it is drawn as it will be typed.
        parts: says()
          .split(/\{(title|command)\}/)
          .map((part) =>
            part === "title"
              ? { untrusted: title }
              : part === "command"
                ? { untrusted: stored, ltr: true }
                : part,
          ),
        tone: "info",
        action: {
          label: t("app.toast.storedCommand.type"),
          onSelect: () => {
            // Withdrawn, and drawn until it has faded.
            if (!handles.offer) return;
            const wrote = writeToPane(paneId, stored);
            if (wrote !== "written") {
              useWorkspace
                .getState()
                .pushNotice(paneWriteRefusal(wrote, t("app.notice.storedCommandNoShell")));
            }
          },
        },
      });
    }

    function withdrawOffer() {
      if (handles.offer) useWorkspace.getState().dismissToast(handles.offer);
      handles.offer = null;
    }

    // A program in this pane asking to write the system clipboard, through OSC 52.
    //
    // Here for the reason `pane://cwd` is — the payload names the backend's pane id and
    // the store keys panes by the UI's — and for one more that matters to this event in
    // particular: the question is about *this* pane's program, so a request raised by a
    // pane that has gone should never be answerable, and a listener that lives with the
    // pane is what makes that true without any extra bookkeeping.
    const clipboardUnlisten = onHost<api.ClipboardWriteRequest>(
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

    // And one asking to *read* it. The host decides and hands over; this draws the question.
    const clipboardReadUnlisten = onHost<api.ClipboardReadRefusal>("clipboard://read-refused", (payload) => {
      if (payload.paneId === handles.backendPaneId) noteClipboardReadRefused(paneId, payload);
    });
    const clipboardReadAskedUnlisten = onHost<api.ClipboardReadAsked>("clipboard://read-asked", (payload) => {
      if (payload.paneId === handles.backendPaneId) noteClipboardReadAsked(paneId, payload);
    });

    // The program in this pane started, or stopped, reading input it does not echo.
    //
    // Here for the reason `pane://cwd` is — the payload names the backend's pane id and
    // the store keys panes by the UI's — and this is the only place both are known. The
    // window cannot observe the fact for itself at all: it is the pty master's line
    // discipline, and for a daemon-supervised pane that fd is in another process.
    const secureInputUnlisten = api.on<api.PaneSecureInput>(
      "pane://secure-input",
      (payload) => {
        const taking = handles.takingBack;
        if (taking?.sessionId === payload.paneId) taking.secureInput = payload.active;
        if (handles.disposed || payload.paneId !== handles.backendPaneId) return;
        heardSecure = payload.active;
        if (payload.active) handles.field.passwordRead();
        markPaneSecureInput(paneId, payload.active);
      },
    );

    const exited = (payload: { paneId: string; exitCode: number | null }) => {
      markPaneExited(paneId, payload.exitCode);
      withdrawOffer();
      // The supervisor's id goes with the session it named. A snapshot that kept it
      // would send the next launch to ask a daemon about a pane it has finished
      // with, and the answer would be a refusal in place of a restored shell.
      setPaneBackend(paneId, null);
      // The backend closes an open Block through `on_session_end`, so `block://finished`
      // is on its way — but a shell killed from outside can lose the race, and a pane
      // whose Block never opened has nothing coming at all. Either way the command in
      // this pane is not running, and saying so here costs nothing when the finish
      // arrives as well.
      clearRunningBlocks(paneId);
      // The same fact in the Debug surface's log feed, and it has to be recorded here
      // for the reason the whole handler is here: `pane://exited` names the backend's
      // pane id and only this component holds both. The line below is written into
      // one xterm buffer and is gone with the pane; the feed is where an exit can
      // still be read beside the agent event that caused it.
      noteLogLine(lineFromPaneExit(paneId, payload.exitCode, new Date().toISOString()));
      handles.images.writeAfter(
        `\r\n\x1b[90m[process exited${
          payload.exitCode === null ? "" : ` with status ${payload.exitCode}`
        }]\x1b[0m\r\n`,
      );
    };
    const exitUnlisten = onHost<{ paneId: string; exitCode: number | null }>(
      "pane://exited",
      (payload) => {
        const taking = handles.takingBack;
        if (taking?.sessionId === payload.paneId) taking.ended = () => exited(payload);
        else if (payload.paneId === handles.backendPaneId) exited(payload);
      },
    );

    // The other way a pane stops producing output, and the one that is not an ending.
    //
    // Everything below is the mirror of the exit handler above, and every difference is
    // deliberate. The supervisor id is *kept*, because it is what the offer to look for
    // the session again is made with. Nothing is written about a status, because none
    // was observed. And the running Blocks are cleared for the same reason they are on
    // an exit — this window will see no more of them either way, and a rail that went on
    // showing a command as running here would be reporting on a stream it stopped
    // receiving.
    const lost = (payload: api.SupervisorLost) => {
      // The write gate, before anything else: the pane may already be holding
      // keystrokes from a user who has not read the banner yet.
      handles.supervisorLost = payload.reason;
      markPaneSupervisorLost(paneId, payload.reason);
      clearRunningBlocks(paneId);
      // And the secure-input claim, for the same reason the running Blocks go: it was
      // an observation arriving on the connection that has just ended. The pane may
      // still be at a password prompt; this window can no longer see, and a mark left
      // standing would be a stale reading drawn as a current one.
      markPaneSecureInput(paneId, false);
      // Per pane rather than per supervisor, unlike the notice below. The rail carries
      // one sentence because the connection ended once; the feed is a record of what
      // happened to each pane, and six panes losing their session is six things that
      // happened.
      noteLogLine(lineFromSupervisorLost(paneId, payload.reason, new Date().toISOString()));
      term.write(supervisorLostBanner(payload.reason));
      // And the window's own account of who owns the panes, which Settings draws from
      // a snapshot rather than from this event. Without it that row keeps its green
      // dot and its bare socket — a working connection claimed a few pixels away from
      // the pane saying the connection has gone. Serialised in the store, so a
      // supervisor holding six panes does not make six overlapping reads.
      supervisorChanged();
      // One sentence for the window, not one per pane. `pushNotice` drops a duplicate,
      // so a supervisor holding six panes raises this once — the reason is identical
      // across them, because it is the connection that ended rather than any pane.
      pushNotice(
        t("terminalPane.lostTheConnectionToThe", { reason: asSentence(payload.reason) }),
      );
    };
    const supervisorUnlisten = onHost<api.SupervisorLost>(
      "pane://supervisor-lost",
      (payload) => {
        const taking = handles.takingBack;
        if (handles.disposed) return;
        if (taking?.sessionId === payload.pane_id) {
          // Whatever was still to come of the replay went with the connection.
          taking.ended = () => lost(payload);
          taking.parsed = true;
          taking.settle();
        } else if (payload.pane_id === handles.backendPaneId) lost(payload);
      },
    );

    // The same kind of loss arriving from a tmux control-mode stream instead of a
    // supervisor socket, and the same discipline: the write gate first, no exit
    // claimed, running Blocks and the secure-input mark withdrawn because the
    // stream they arrived on has ended. The store hears this event too and sets the
    // pane's record; this handler owns what only the mount can — the handle that
    // gates keystrokes, and the terminal the banner is written into.
    const tmuxCcUnlisten = api.on<api.TmuxCcEvent>("tmuxcc://event", (event) => {
      if (handles.disposed || event.kind !== "ended") return;
      if (!handles.backendPaneId || !event.paneIds.includes(handles.backendPaneId)) return;
      const pane = useWorkspace.getState().panes[paneId];
      const host = pane?.remote ? pane.sshProfile : undefined;
      const reason = host
        ? hostLost(host, event)
        : "tmux control mode ended" + (event.reason ? ` (${event.reason})` : "") + ".";
      handles.supervisorLost = reason;
      clearRunningBlocks(paneId);
      markPaneSecureInput(paneId, false);
      term.write(host ? hostLostBanner(reason) : controlModeEndedBanner(reason));
    });

    // A pane that arrived here already scrolled — into the middle of a build log, say —
    // has a header and a distance to draw, and this component's state starts empty.
    // Computed once rather than waiting for a scroll that may never come.
    if (readopted) viewportMoved();
    // The layout effect below ran before there was a terminal in this host to tell.
    followSight(paneId, host, shownRef.current);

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
      keyboard?.removeEventListener("focus", onKeyboardFocus);
      bellSub.dispose();
      // The element is about to go; a timer left running would clear an attribute on a
      // detached node, which is harmless, and would hold the node until it fired, which
      // is not.
      if (bellTimer !== null) clearTimeout(bellTimer);
      userInputSub?.dispose();
      dataSub.dispose();
      binarySub.dispose();
      resizeSub.dispose();
      pathSub.dispose();
      scrollSub.dispose();
      resizeStickySub.dispose();
      bufferSub.dispose();
      altScreenSub.dispose();
      anchorRenderSub.dispose();
      frameSub.dispose();
      exclusiveSelectionSub.dispose();
      anchorBufferSub.dispose();
      anchorResizeSub.dispose();
      anchorScreen.disconnect();
      // And the pane leaves the published set with it. A pane closed while `vim` was up
      // would otherwise stay in the set for the life of the window, and the strip would
      // go on saying a program owns a grid that no longer exists.
      publishAltScreen(paneId, false);
      // The mode's callback goes before the mode does, so leaving it cannot set state on
      // a component that is on its way out. Left on across a move, the mode would come
      // back drawing a cursor with no strip to say so: the mount on the other side starts
      // with no view of it and has no way to be told about one it did not enter.
      handles.onScrollback = null;
      exitScrollback(paneId);
      // A frame scheduled and not yet run would call a setter belonging to a component
      // that is going away — and on a pane that is only moving, would do it from the
      // mount that no longer owns the terminal.
      if (behindFrame !== null) cancelAnimationFrame(behindFrame);
      void startedUnlisten.then((un) => un());
      void finishedUnlisten.then((un) => un());
      host.removeEventListener("paste", onPaste, true);
      for (const kind of ["mousedown", "mouseup", "mousemove", "wheel"] as const) {
        host.removeEventListener(kind, onPointerEvent as EventListener, true);
      }
      host.removeEventListener("copy", onCopy, true);
      host.removeEventListener("mousedown", onExpandClick, true);
      endRectangle();
      host.removeEventListener("mousedown", onPromptPress, true);
      host.removeEventListener("mouseup", onPromptRelease, true);
      ghost.remove();
      // Nothing is drawn while the pane is moving, so nothing answers a key.
      handles.suggestion = null;
      handles.typedMenu.hide();
      handles.guesses.drop();
      void cwdUnlisten.then((un) => un());
      void integrationUnlisten.then((un) => un());
      void titleUnlisten.then((un) => un());
      void progressUnlisten.then((un) => un());
      void programStatusUnlisten.then((un) => un());
      void agentPausedUnlisten.then((un) => un());
      // Synchronous, unlike the IPC subscriptions around it: a parser handler belongs to
      // the terminal, and a pane being moved keeps its terminal. Disposing it here is
      // what stops a re-mount from stacking a second handler on the same instance.
      promptHandler.dispose();
      aliasHandler.dispose();
      // The pane may only be moving, and the mount on the other side starts its own.
      // Left running, this one would report a command the new mount is still waiting to
      // type.
      if (promptWait !== null) clearTimeout(promptWait);
      void clipboardUnlisten.then((un) => un());
      void clipboardReadUnlisten.then((un) => un());
      void clipboardReadAskedUnlisten.then((un) => un());
      void secureInputUnlisten.then((un) => un());
      void exitUnlisten.then((un) => un());
      void supervisorUnlisten.then((un) => un());
      void tmuxCcUnlisten.then((un) => un());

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
      handles.field.dispose();
      handles.colours.dispose();
      handles.cover.dispose();
      handles.guesses.dispose();
      unsavedOutput.delete(paneId);
      withdrawOffer();
      // The cards and the path spans go with the pane and not with the mount. A pane that
      // is only moving keeps its terminal, its scrollback and its markers, so it keeps its
      // cards too; this is the branch where the terminal itself is about to be disposed.
      disposeCardsOn(term);
      disposePathsOn(term);
      handles.history.dispose();
      // Held image-gate bytes go with the pane: an addon fetch resolving after this
      // must find nothing to write into a disposed terminal.
      handles.images.dispose();
      handles.drawing.dispose();
      // The mark has nothing left to protect once the pane is gone.
      endPaneMove(paneId);
      if (handles.provisional) arrivingPane(paneId)?.failed(new Error(t("windowMove.closed")));
      else if (handles.backendPaneId) void api.ptyClose(handles.backendPaneId).catch(() => {});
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

  // A layout effect, so a pane coming back is drawn before the browser paints it.
  useLayoutEffect(() => {
    if (hostRef.current) followSight(paneId, hostRef.current, shown);
  }, [paneId, shown]);

  // Apply appearance in place, so a theme or font change is instant and does not
  // disturb the running session.
  useEffect(() => {
    if (pictureRef.current) drawPicture(pictureRef.current, toXtermTheme(findPalette(paletteId)), appearance);
    const handles = handlesByPane.get(paneId);
    const host = hostRef.current;
    if (!handles || !host) return;
    applyAppearance(handles.term, handles.cover, appearance, { paletteId, fontFamily, fontSize });
    // A font change alters cell size, so the grid has to be remeasured.
    safeFit(handles, host);
    // And again once a bundled face that was still loading has arrived. A failure leaves
    // the pane measured in the fallback, which is what it was before this line existed.
    void measureOnceLoaded(handles.term, () => !handles.disposed).then(
      (measured) => measured && safeFit(handles, host),
      () => {},
    );
    // `paletteRegistry` is not read here: it is what `applyAppearance` resolves
    // `paletteId` through, so an edit to a custom palette has to re-run this even though
    // every other value is unchanged. Nor is `dark`, which re-runs this because switching
    // it moves the `dark` class, and `toXtermTheme` reads the terminal tokens that selects.
    // `picture` is read where it is drawn, and re-runs this when it is loaded or goes.
  }, [paneId, appearance, picture, paletteId, dark, fontFamily, fontSize, paletteRegistry, extensionPalettes]);

  // The size tmux keeps this pane at, or its own again.
  useEffect(() => {
    const handles = handlesByPane.get(paneId);
    const host = hostRef.current;
    if (!handles || !host || (!held && !handles.held)) return;
    handles.held = held && { grid: held, fontSize, room: handles.held?.room ?? null };
    handles.letGo = !held;
    if (!held) handles.term.options.fontSize = fontSize;
    safeFit(handles, host);
  }, [paneId, held, fontSize]);

  // The text field (#1032), only where nothing the window knows of stands against it. The host is
  // asked for the rest, at each prompt.
  const commandField = appearance.commandField;
  const fieldAllowed = useWorkspace((s) => {
    const pane = s.panes[paneId];
    return (
      s.appearance.commandField &&
      !!pane &&
      !(pane.remote || pane.tmuxCc || pane.exited || pane.connecting || pane.supervisorLost || pane.secureInput) &&
      !s.broadcast?.paneIds.includes(paneId) &&
      !paneHoldsApproval(s, paneId)
    );
  });
  useEffect(() => {
    handlesByPane.get(paneId)?.field.allow(fieldAllowed);
  }, [fieldAllowed, paneId]);
  useEffect(() => {
    if (commandField && active && (remote || isTmuxCc)) {
      handlesByPane.get(paneId)?.field.isNever(isTmuxCc ? "commandField.never.tmux" : "commandField.never.elsewhere");
    }
  }, [commandField, active, remote, isTmuxCc, paneId]);
  const [keeper, setKeeper] = useState<FieldKeeper | null>(null);
  useEffect(() => setKeeper(commandField ? (handlesByPane.get(paneId)?.field ?? null) : null), [commandField, paneId]);
  const keymap = useKeymap();

  // Focus follows the active pane — but never while something is layered over the
  // workspace. A pane holding focus under a dialog sends the dialog's keystrokes to
  // the shell instead, and `Return` in an approval sheet would run a command. The
  // overlays focus their own controls; this is the guard that makes a future one
  // safe by default.
  useEffect(() => {
    const handles = handlesByPane.get(paneId);
    if (!handles) return;
    if (active && !blocked) {
      if (!keyboardIsHeld()) focusPane(paneId);
    } else {
      handles.field.release();
      // Explicitly given up rather than left to the browser. A pane now stays mounted
      // when its tab is hidden and when another surface is up, and `active` going false
      // is the only signal that arrives in every one of those cases. Relying on
      // `display: none` to drop focus would make typing in the History search box a
      // question about which engine is underneath. Blurring something that does not
      // hold focus is a no-op, so this costs nothing in the ordinary pane switch.
      handles.term.blur();
    }
  }, [active, blocked, paneId]);

  // Let the pane's own strip be told what vi-mode scrollback is doing. Declared after
  // the mount effect above, so the handles it reaches for already exist — and reassigned
  // on the far side of a move, where the terminal is adopted and the component is new.
  useEffect(() => {
    const handles = handlesByPane.get(paneId);
    if (!handles) return;
    handles.onScrollback = setScrollbackView;
    // And the paste dialog, for the same reason and on the same terms: `pasteIntoPane` is
    // called from the paste-history picker, which is an overlay holding a pane id. A pane
    // with nothing mounted here refuses the paste rather than sending it ungated.
    handles.requestPasteConfirm = setPasteConfirm;
    return () => {
      if (handles.onScrollback === setScrollbackView) handles.onScrollback = null;
      if (handles.requestPasteConfirm === setPasteConfirm) handles.requestPasteConfirm = null;
    };
  }, [paneId]);

  // The mode lasts exactly as long as the pane holds the keyboard. Without this it would
  // survive a tab switch and an overlay opening — a window-level handler eating every
  // bare key for a pane that is not on screen, with its one mark out of sight. Escape
  // and the chord are the ways out that a user performs; this is the one the workspace
  // performs on their behalf, and it is the same condition that decides focus above.
  useEffect(() => {
    if (!active || blocked) {
      exitScrollback(paneId);
      exitHints(paneId);
    }
  }, [active, blocked, paneId]);

  // The pattern field takes the keyboard the moment it opens, and starts empty. Keyed on
  // the flag rather than on the whole view, so typing into the field — which changes the
  // view on every keystroke — cannot clear what is being typed.
  const searching = scrollbackView?.searching ?? false;
  useEffect(() => {
    if (!searching) return;
    setPattern("");
    patternRef.current?.focus();
  }, [searching]);

  // Close the context menu on any outside interaction.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    // In capture, since focus stays in the terminal: Escape closes the menu and goes no further.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("click", close);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [menu]);

  /** Whether this press is the paste click. The program's own, where it has the mouse. */
  const pastesOnClick = (button: "middle" | "right", event: React.MouseEvent) =>
    appearance.pasteOnClick === button &&
    // Control-click raises the menu's event with the first button, and still means the menu.
    event.button === (button === "middle" ? 1 : 2) &&
    handlesByPane.get(paneId)?.term.modes.mouseTrackingMode === "none";

  const onContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    if (pastesOnClick("right", event)) return pasteClipboard(paneId);
    // Which terminal the press landed in, before anything is read. On form B this surface
    // contains the column as well as the live shell, and answering for the live terminal
    // about a press inside a card would report the wrong selection and expand the wrong
    // row. A card with nothing drawn under its header resolves to no terminal at all, and
    // the menu says which of the two reasons it is rather than acting on the live one.
    const under = terminalUnder(paneId, event.target);
    const inGrid = under?.term?.getSelection() ?? "";
    const inCards = inGrid ? null : selectedInCards(paneId);
    const selection = inGrid || (inCards?.text ?? "");
    const covered = inCards?.covered ?? handlesByPane.get(paneId)?.cover.isSelected() ?? false;
    // Offer to act on whatever is under the pointer, not just the selection. Its row is the
    // link's own text, so not for one with a covered value in it.
    const link = selection && !holdsCopy(selection, covered) ? (findLinks(selection)[0] ?? null) : null;
    setMenu({
      x: event.clientX,
      y: event.clientY,
      selection,
      covered,
      joinable: (joinedSelection(paneId)?.joined ?? 0) > 0,
      link,
      blockId: under?.blockId ?? null,
      absent: under?.absent ?? null,
      // Resolved at the moment of the click, because the menu is a snapshot of what was
      // under the pointer and the buffer keeps moving underneath it.
      span: expandAtPointer(under?.term, event.clientX, event.clientY),
    });
  };

  return (
    <div
      ref={surfaceRef}
      className="terminal-surface min-h-0 min-w-0 flex-1"
      // Named for the surface rather than for anything in it, and for one reader: the
      // visual harness. `tests/e2e/appearance.e2e.ts` measures the colour this rectangle
      // is painted out of a rendered frame, and the only other way to point at it is
      // `.terminal-surface` — a class, which a scenario must not select by: a class is
      // paint and can be renamed by a stylesheet tidy that has no idea a test depends
      // on it.
      data-testid="pane-well"
      // Which of the two wells this pane is on, as an attribute rather than as a
      // colour, so a stylesheet can key a second well off it and nothing in this file has
      // to know a second colour's name. No sheet the page loads reads it. `undefined` and not
      // `false`, because React writes `data-alt-screen="false"` for the boolean and CSS
      // would match on it.
      data-alt-screen={altScreen || undefined}
      // While this pane is reading input it does not echo, three things about it behave
      // differently — its screen is not being saved, a broadcast covering it is sending
      // nothing, and a paste into it is not being kept. The strip below says what; this is
      // what makes the pane findable in a split without reading four strips. Amber rather
      // than red: nothing has gone wrong. `undefined` and not `false`, for the reason
      // `data-alt-screen` gives above.
      data-secure-input={secureInput || undefined}
      style={{
        // The pane's own terminal face, published to the bars drawn on its grid.
        //
        // `--pane-font` exists so that the bars follow whatever face the terminal
        // is set to, and it was an alias of `--font-mono`, which `App` writes on the
        // root from `appearance.fontFamily`. That is the *workspace* font. A pane
        // carries its own — `paneAppearance` resolves `pane.fontFamily` over it, which
        // is how a terminal profile gives one pane a different face — so on any pane
        // with a profile font, the sticky header drew `$ npm test` in one face directly
        // above the same command drawn by xterm in another.
        //
        // Written on the pane rather than on `:root` for that reason: a global cannot be
        // right in a split the moment two panes disagree. It is a preference and not a
        // per-frame value — this component already re-renders on `fontFamily`, so
        // nothing new enters React and nothing is written per frame.
        "--pane-font": fontFamily,
        // The terminal's colours on this pane alone, where its palette brings a background.
        ...ground,
        // The terminal's own token, light in the light theme and the darkest surface in the
        // dark one (spec 048). xterm paints the same value from `toXtermTheme`.
        background: "var(--terminal)",
        // A column, and the padding has moved off this box onto the grid's own wrapper
        // below. The well now opens with a header naming the pane, which is full-bleed:
        // it rules across the whole width of the well and cannot be inset by a padding
        // the grid needs and it does not. Nothing else moved — the wrapper is
        // `position: relative`, so every bar that positions itself against the pane
        // still spans the same box it always did, with `top: 0` now meaning *under the
        // header* rather than over it, which is the whole of the arithmetic change.
        display: "flex",
        flexDirection: "column",
        // The well: zone 3's subject, and a bounded region rather than a patch of the
        // same colour as the page around it. `--terminal` is the theme's, or the palette's
        // where a Ghostty theme brings a background of its own (#1025).
        //
        // One well per pane, which is what "one scroll container per pane" means when a
        // tab is split: each pane is bounded on its own and the divider between two of
        // them separates two wells rather than cutting one in half.
        //
        // **No corner and no resting border, and that is the v3 design rather than a
        // deletion.** `Tervin.dc.html:199` draws the well as the `<section>` that *is* the
        // centre column: filled with the design's own `--well`, no radius, no border, the strip
        // ruled off the top of it and nothing else around it. A rounded slab with a rim
        // read as a panel floating in a column it was supposed to be. The rule
        // above it is `.terminal-band`'s; the rules to either side are the Threads column's
        // and the dock's; the rule below is the composer's. Each boundary is drawn once, by
        // the thing on the page side of it, which is the arrangement the design uses.
        //
        // `overflow: hidden` stays and is unrelated: it bounds the bars this file
        // positions against the pane, and it was load-bearing for the corner as well.
        //
        // The secure-input mark went with the border and is now
        // `.terminal-surface[data-secure-input]` in `tervin/terminal.css` — an inset ring rather than
        // a border, for the reason `[data-file-drop]` and `[data-bell]` already give: a
        // border changes the box xterm measures its grid from, so a mark that came and went
        // would reflow the terminal and tell the shell it had been resized.
        minHeight: 0,
        minWidth: 0,
        overflow: "hidden",
        position: "relative",
        // React's `CSSProperties` has a key per CSS property and no room for a custom
        // one. The cast is what every inline custom property costs; it is on the whole
        // object because a per-key one is not expressible.
      } as React.CSSProperties}
      onMouseDown={(event) => {
        onFocus();
        // On the press, where X11 terminals paste too.
        if (!pastesOnClick("middle", event)) return;
        event.preventDefault();
        pasteClipboard(paneId);
      }}
      onContextMenu={onContextMenu}
    >
      {/*
        Which pane this is, where it is, and what Tervin can see of it. Outside the box
        the bars position themselves against, because it is not a bar: it takes a rung of
        the well rather than covering one, and nothing under it is ever hidden by it.
      */}
      <PaneHead paneId={paneId} active={active} altScreen={altScreen} />
      {heldPicture && (
        <PicturePanel
          // Another picture is another sheet: an answer about the first must not close it.
          key={heldPicture.sheet.path}
          held={heldPicture}
          insert={(path) => putPath(paneId, path)}
          onClose={() => {
            setHeldPicture(null);
            focusPane(paneId);
          }}
        />
      )}

      <div
        // The grid and everything drawn on it. It carries the padding the surface used
        // to, and `position: relative` so it — rather than the surface — is what the
        // bars below measure `top`, `bottom`, `left` and `right` against. Those four are
        // resolved against a containing block's *padding* box, so `left: 0` still reaches
        // the well's inside edge and not the inside of the padding: the bars span exactly
        // the width they did before this wrapper existed.
        //
        // **The four sides are the design's well, plus the Block card's accent bar.**
        // `Tervin.dc.html:214` insets the well's content by `14px 16px 18px`; 18 is on no
        // rung of the spacing scale and 16 is the one above it, so the foot is 16px and
        // that two-pixel approximation is the whole of what this padding does not match.
        // The left is those 16 plus the card's 3px accent bar, which is drawn in this
        // padding rather than over the first character of every row.
        //
        // **There is no reserved column for received-at times.** One stood here from
        // 2026-09-19, about 86px and eleven columns of every pane, on the owner's decision
        // to follow the design's leading time column. The owner reversed it on 2026-11-14
        // after seeing it: beside a bare prompt the column is empty and reads as a layout
        // bug. The time is drawn at a row's trailing end where the row has room for it,
        // which `terminal/blockcards.ts` decides, and costs the grid nothing.
        // `the_grids_leading_inset_is_the_persons_space_and_the_accent_bar_and_no_stamp_column`
        // in `terminal/blockcards.test.ts` holds this line.
        style={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          position: "relative",
          // The rows a text field pushes out at the top are not drawn over the pane's header.
          overflow: commandField ? "clip" : undefined,
          // The person's own (#991), and the four sides above until they change it. The grid is
          // measured again by the observer on its host, so the program is told.
          ...terminalSpace(appearance, altScreen && !appearance.fullScreenPadding),
        }}
      >
        {/* The picture a person chose (#995), first so everything else is drawn over it. */}
        <div
          ref={pictureRef}
          hidden
          aria-hidden="true"
          data-testid="terminal-picture"
          style={{
            position: "absolute",
            inset: 0,
            backgroundSize: "cover",
            backgroundPosition: "center",
            pointerEvents: "none",
          }}
        />

        {/*
          What this pane is doing to your keystrokes, top edge first and in that order of
          consequence: a password prompt outranks a broadcast, which outranks a reminder of
          which command produced the output. All three can be true at once, so they stack
          rather than cover one another.
        */}
        {secureInput && <SecureInputStrip announce={active} />}

        {/*
          The mark, in every pane the broadcast covers — including the ones without focus,
          which is the point of it. Above the sticky header rather than over it, because
          both are true at once and the one that says where your keystrokes are going is
          not a thing to hide under a command name.
        */}
        {broadcastLabel && (
          <BroadcastStrip
            label={broadcastLabel}
            announce={active}
            top={secureInput ? BROADCAST_STRIP_H : 0}
          />
        )}

        {sticky && (
          <div
            // Pinned over the output rather than pushing it down: the terminal's row count
            // is what the shell was told, and taking a row away mid-session would reflow
            // everything and misalign a full-screen program.
            //
            // `well-strip` because this is inside the well: it draws over the grid, in the
            // well's own material, and the command it carries is the same string the
            // terminal drew two lines up — so it takes the well's text colour rather than
            // the page's, which is near-black in the light theme. `well-mark` is the rest of
            // it: one 28px line at the grid's own face and size, which this bar used
            // to assemble out of a 3px padding and a 16px line-height.
            className="well-strip well-mark"
            style={{
              position: "absolute",
              // Below whichever strips are up, so they stack instead of one covering the
              // other. Both are the same height, which is what makes this arithmetic
              // rather than a measurement — see `BROADCAST_STRIP_H`.
              top:
                (secureInput ? BROADCAST_STRIP_H : 0) + (broadcastLabel ? BROADCAST_STRIP_H : 0),
              left: 0,
              right: 0,
              zIndex: 5,
              borderBottom: "1px solid var(--terminal-border)",
              // Clicks belong to the terminal underneath; this is a label, not a control.
              pointerEvents: "none",
            }}
            aria-hidden="true"
            // Named, because it cannot be found any other way. It is hidden from the
            // accessibility tree — it repeats a line the terminal has already drawn — so
            // there is no role and no name to query it by, and the shape it used to be
            // found by was its position in the tree: the only `aria-hidden` child of the
            // pane. It is a grandchild now that the well opens with a header, and a
            // structural selector that quietly matched nothing would have made two
            // `blocknav` assertions pass on `null`.
            data-testid="sticky-command"
            title={mask(sticky)}
          >
            {/* One flex item, not two, and the ellipsis is on it. `.well-mark` is a flex
                container, so a bare text node would be an anonymous item that
                `text-overflow` cannot reach — which is what this bar relied on while it
                was a block box. */}
            <span className="min-w-0 truncate">
              {"$ "}
              {mask(sticky)}
            </span>
          </div>
        )}
        <div
          ref={hostRef}
          // `display: flex` rather than block: if anything ever does leave a second
          // element behind, it cannot silently stack and shrink the real terminal.
          //
          // No scrolling box around it. The deleted prototype stacked a column of card
          // terminals above this one and needed a shared `overflow-y` for the pair; a card
          // is decorations over the live terminal's own rows again, so the grid is the only
          // child the well has and `overflow` is left alone, which is what lets the accent
          // bar bleed three pixels into the pane's padding.
          style={{ width: "100%", height: "100%", display: "flex", minHeight: 0 }}
        />

        {/*
          The finished commands, in the rows above the prompt that the grid is not using
          (spec 049). Positioned over the grid's empty rows rather than beside the grid, so
          the terminal keeps its size; `anchorToBottom` writes the height.
        */}
        {/* The pane's own face and size, which the grid draws in. */}
        <div style={{ fontSize, fontFamily: "var(--font-mono)", ...cardLook(appearance) }}>
          <HistoryColumn
            paneId={paneId}
            ground={ground}
            onEscape={() => focusPane(paneId)}
            onSelectStart={() => handlesByPane.get(paneId)?.term.clearSelection()}
            onLink={(match) => void activateLink(match, paneId, linkActions)}
            onFill={(line) => fillEmptyPrompt(paneId, line)}
            onInsert={(line) => {
              const wrote = writeToPane(paneId, line);
              if (wrote !== "written") useWorkspace.getState().pushNotice(paneWriteRefusal(wrote, t("card.put.noShell")));
              return wrote === "written";
            }}
            canSave={canSave}
            columnRef={(el) => {
              if (el) columnsByPane.set(paneId, el);
              else if (columnsByPane.get(paneId)?.isConnected === false) columnsByPane.delete(paneId);
              // A column that mounts after the grid has drawn gets its height at once.
              if (el) handlesByPane.get(paneId)?.term.refresh(0, 0);
            }}
          />
        </div>

        {/*
          The Block cards' headers, drawn into elements xterm owns.

          A portal per card rather than a component tree of its own, because the element is
          the decoration's and this is the only way React may write into one. The list is
          published by the registry through `useSyncExternalStore`, and it changes when a
          Block starts, ends, grows or scrolls into view for the first time, and never
          on the `onRender` that fires for every decoration on every frame, which is what
          keeps the invariant: what changes per frame does not live in React.
        */}
        {cards.map((card) =>
          createPortal(
            <BlockHeader
              command={card.command}
              status={card.status}
              durationMs={card.durationMs}
              exitCode={card.exitCode}
              agent={card.agent}
              role={card.role}
              beganBeforeScrollback={card.beganBeforeScrollback}
              rows={card.rows}
              // Null unless the row-tint ceiling has decided this card's fill, which is
              // what keeps the clause off every ordinary Block: the count is the tints the
              // registry is holding, and the ceiling is the only thing that makes it
              // differ from the Block's rows once the card has caught up with its output.
              filledRows={card.fillBounded ? card.tints.length : null}
            />,
            card.element!,
            card.blockId,
          ),
        )}

        {commandField && keeper && (
          <div style={{ fontSize, fontFamily: "var(--font-mono)" }}>
            <CommandField
              field={keeper}
              nameId={paneNameId(paneId)}
              active={active}
              hidden={altScreen}
              shellKey={keymap.keysFor("terminal.commandField")}
              onFocus={onFocus}
              onHeight={(px) => setFoot(paneId, px)}
              toShell={() => keeper.editInShell((text) => fieldToShell(paneId, text))}
              control={(key) => submitToPane(paneId, key === "c" ? "\x03" : "\x04")}
              history={() => useWorkspace.getState().setCommandHistory(true)}
              complete={(line) => completeInField(paneId, line)}
            />
          </div>
        )}

        {/*
          The mark for vi-mode scrollback, on the bottom edge where a modal editor puts its
          own status and command line — which is also where `/` belongs.

          It takes the edge from `BehindStrip` below rather than stacking with it, for the
          reason that strip gives about the connection strip: two strips on one edge read as
          a mistake. Nothing is lost by it. The distance to the bottom is what `BehindStrip`
          says, and this one says where the cursor is in the whole buffer and offers `G` to
          reach the end of it, which is more than the distance and the jump between them.
        */}
        {scrollbackView && (
          <ScrollbackStrip
            view={scrollbackView}
            pattern={pattern}
            inputRef={patternRef}
            onPattern={setPattern}
            onSubmit={() => {
              runScrollbackPattern(paneId, pattern);
              // Back to the terminal whenever the field has closed itself, so the motions
              // are answerable again; on a miss the field is still open and keeps focus.
              if (!handlesByPane.get(paneId)?.scrollback?.searching) {
                focusPane(paneId);
              }
            }}
            onCancel={() => {
              closeScrollbackPattern(paneId);
              focusPane(paneId);
            }}
          />
        )}

        {/*
          Where the bottom is, while you are not at it.

          Suppressed under the connection strip below rather than stacked over it: both sit
          on the same edge, and a pane whose session has ended has one thing worth saying
          and it is not how far up the output you are.
        */}
        {behind > 0 && !scrollbackView && !supervisorLost && !(remote && (exited || connecting)) && (
          <BehindStrip
            behind={behind}
            onJump={() => {
              const handles = handlesByPane.get(paneId);
              if (!handles) return;
              handles.term.scrollToBottom();
              // The keyboard goes back where it was. A button inside the terminal surface
              // keeps focus after a click, so without this the keystroke that follows
              // "jump to the bottom" would go to the button rather than to the shell.
              focusPane(paneId);
            }}
          />
        )}

        {/*
          Only for a pane that reaches off this machine. A local shell that exits has
          already said so on its own last line and is closed with ⌘W; a connection that
          drops is a different event, and the difference is that the thing at the other
          end is gone rather than finished.
        */}
        {remote && !supervisorLost && (exited || connecting) && (
          <ConnectionStrip
            connecting={connecting}
            exitCode={exitCode}
            command={reachesHost}
            onReconnect={() => reconnectPane(paneId)}
          />
        )}

        {/*
          For any pane, local or remote, because losing a supervisor is not about what the
          pane was opened to run. It takes precedence over the strip above: a pane cannot
          both have watched its command exit and have lost sight of it, and the sentence
          that claims an exit is the wrong one whenever this is set.
        */}
        {supervisorLost && isTmuxCc && !tmuxHost && <ControlModeEndedStrip reason={supervisorLost} />}
        {supervisorLost && tmuxHost && (
          <HostLostStrip paneId={paneId} host={tmuxHost} lost={supervisorLost} />
        )}
        {supervisorLost && !isTmuxCc && (
          <SupervisorLostStrip
            reason={supervisorLost}
            connecting={connecting}
            {...(remote ? { hostCommand: reachesHost } : {})}
            onReattach={() => reattachPane(paneId)}
            onNewSession={() => reconnectPane(paneId)}
          />
        )}
      </div>

      {/*
        What a full-screen program has taken over, and what Tervin stopped doing while it
        has it. Not beside a lost supervisor or an ended remote session: those outrank
        "recording is paused".

        In normal flow, below the grid: a program on the alternate screen draws its own
        command line on the last row (`:` in vim, `(END)` in less), and drawn over the grid
        these bars hid it. So the program is told of the rows it has.
      */}
      {altScreen &&
        !supervisorLost &&
        !(remote && (exited || connecting)) &&
        !scrollbackView && <AltScreenStrip command={runningCommand && mask(runningCommand)} />}

      {/*
        An approval for the Thread running here, at the pane's foot and in normal flow:
        it takes rows from the grid rather than covering any, and takes no focus.
      */}
      <PaneApproval paneId={paneId} />

      {/*
        The three things that are drawn over the *whole* pane rather than on the grid,
        and so are siblings of the wrapper above rather than children of it: a menu
        anchored to the pointer, and two questions that must be answered before the
        keystrokes they are about are sent. Each of them may cover the header, which is
        right — a modal question about this pane is not a thing to read around.
      */}
      {menu && (
        <ContextMenu
          state={menu}
          paneId={paneId}
          actions={linkActions}
          onClose={() => setMenu(null)}
        />
      )}

      {pasteConfirm && (
        <OncePagesAway>
          <PasteConfirmDialog
            paste={pasteConfirm}
            onCancel={() => setPasteConfirm(null)}
            onConfirm={() => {
              sendPaste(pasteConfirm.text);
              setPasteConfirm(null);
            }}
          />
        </OncePagesAway>
      )}

      {openConfirm && (
        <OncePagesAway>
          <OpenConfirmDialog
            request={openConfirm}
            onCancel={() => setOpenConfirm(null)}
            onConfirm={() => {
              // The resolved path, not the text that was clicked: it is what the dialog
              // showed, and what the answer was about.
              void openThroughHost(openConfirm.path, linkActions, true, openConfirm.at);
              setOpenConfirm(null);
            }}
          />
        </OncePagesAway>
      )}
    </div>
  );
}

// -------------------------------------------------------------------- pieces

/**
 * Height of a bar drawn on the well's edge, in pixels.
 *
 * 28px, the height `.well-mark` gives all four of them: the two that stack on the
 * top edge have to agree, and a stack of two strips of different heights reads as a
 * mistake. It arrived at 22 as `3 + 16 + 3`: a padding and a line box, written out at
 * four call sites, which is a number by accumulation rather than by decision, and is why
 * moving it used to mean editing five places. It is 28, which is the
 * rung the design gives the tightest control it draws.
 *
 * A number here rather than a measurement, because the sticky header has to be offset
 * by exactly this much and reading a rendered height back would mean a frame in which
 * one strip is drawn over the other. `design/terminal-surfaces.test.ts` is what holds
 * it equal to `.well-mark`'s: this constant and that rule are one value in two languages, and
 * only a test can join them.
 */
const BROADCAST_STRIP_H = 28;

/**
 * The well's header: where this pane is, its branch, and what its agent is doing.
 *
 * Drawn on every pane, single or split (spec 048): the folder and the branch moved here from
 * the top bar, and the facts the status bar under the well carried about one pane moved
 * with them. `PaneHeader` draws it; this reads the store field by field, so a `cd` or a
 * command starting re-renders the header and not the terminal around it.
 *
 * **The facts that used to fill the row are in the directory's tooltip.** The program, how
 * Tervin reaches the session, and what Tervin is getting out of it (`seeing` below) are each
 * still said, exhaustively, in one place that does not change shape: a row that gained a
 * segment when a spawn answered would move under the reader.
 *
 * **The pane's name is always in the document**, because `PaneTree` labels the pane's
 * `role="group"` by it. A name somebody typed is drawn; the ordinal is for a screen reader.
 */
function PaneHead({
  paneId,
  active,
  altScreen,
}: {
  paneId: string;
  active: boolean;
  altScreen: boolean;
}) {
  const cwd = useWorkspace((s) => s.panes[paneId]?.cwd ?? "");
  // A path on another machine: this machine's home is not a prefix of it, and git here
  // cannot answer for it.
  const remote = useWorkspace((s) => s.panes[paneId]?.remote ?? false);
  // Named in words, always: what the host prints can say it is any machine.
  const host = useWorkspace((s) => {
    const pane = s.panes[paneId];
    return pane?.tmuxCc && pane.remote ? (pane.sshProfile ?? null) : null;
  });
  const home = useWorkspace((s) => s.environment?.home ?? null);
  const projectRoot = useWorkspace((s) => s.environment?.project_root ?? null);
  const programStatus = useWorkspace((s) => s.panes[paneId]?.programStatus?.state);
  const agentPaused = useWorkspace((s) => s.panes[paneId]?.agentPaused);
  const externalStatus = useWorkspace((s) => s.panes[paneId]?.externalStatus);
  // `Shell::from_env` answers null for anything outside the five shells it knows, so the
  // last arm is a neutral noun: it names no shell and guesses at none.
  const shell = useWorkspace(
    (s) =>
      s.panes[paneId]?.program?.split("/").pop() ??
      s.environment?.shell ??
      t("terminalPane.interactiveSession"),
  );
  // Read from what Tervin launched rather than the kind of connection it was asked for.
  const transport = useWorkspace((s) => {
    const pane = s.panes[paneId];
    if (!pane) return t("terminalPane.localPty");
    if (pane.tmuxCc) return pane.remote ? t("terminalPane.tmuxCcOverSsh") : "tmux -CC";
    if (pane.program && reachesHost(pane.program)) return pane.program.split("/").pop()!;
    if (pane.remote) return t("paneTree.remote");
    return t("terminalPane.localPty");
  });
  const started = useWorkspace((s) => Boolean(s.panes[paneId]?.backendId));
  const exited = useWorkspace((s) => s.panes[paneId]?.exited ?? false);
  // Whose size a tmux window has, where that is not simply this pane's.
  const heldAt = useWorkspace((s) => s.panes[paneId]?.tmuxCc?.held?.window ?? null);
  const shared = useWorkspace((s) => s.panes[paneId]?.tmuxCc?.shared ?? false);
  const noBlocks = useWorkspace((s) => s.panes[paneId]?.noBlocksReason ?? null);
  const unplaced = useWorkspace((s) => s.panes[paneId]?.unplacedBlocksReason ?? null);
  const backendId = useWorkspace((s) => s.panes[paneId]?.backendId);
  const far = useFarShell(backendId);
  // No session, or none in sight: what its shell said last is not said of it now.
  const gone = useWorkspace((s) => Boolean(s.panes[paneId]?.exited || s.panes[paneId]?.supervisorLost));
  const runsIn = useRunsIn(gone ? null : backendId);
  const [settingUp, setSettingUp] = useState(false);
  // The offer goes with the shell it was made for, and does not come back with the next one.
  useEffect(() => {
    if (!far) setSettingUp(false);
  }, [far]);
  const running = useWorkspace((s) => runningInPanes(s, [paneId]).length);
  const threadId = useWorkspace((s) => s.panes[paneId]?.threadId ?? null);
  // The store's own record, not the pane's pointer alone: `forgetThread` can take the row
  // away while the pane goes on running, and a header naming a record that no longer
  // exists is worse than one naming none.
  const thread = useWorkspace((s) => (threadId ? (s.threads[threadId] ?? null) : null));
  const pending = useWorkspace((s) => s.pendingApprovals);
  const broadcast = useWorkspace((s) => s.broadcast?.paneIds.includes(paneId) ?? false);
  const readoutsOn = useWorkspace((s) => anyReadout(s.appearance.readouts));
  const repo = usePaneRepo(cwd, remote);
  const chrome = useContext(PaneChromeContext);

  const head = usePaneHead(paneId, active, () => focusPane(paneId));

  const local = !remote && home && cwd.startsWith(home) ? `~${cwd.slice(home.length)}` : cwd;
  const where = host ? t("terminalPane.on", { host, cwd }) : local;

  /**
   * What Tervin is getting out of this pane, in a few words, always. Exhaustive rather than
   * dropped where nothing is known, because "unknown is a real state". The alternate screen
   * outranks the rest: a program painting the whole grid writes no prompt marks.
   */
  const seeing: { text: string; why: string } = altScreen
    ? {
        text: t("terminalPane.alternateScreen"),
        why: t("terminalPane.aProgramIsPaintingThe"),
      }
    : exited
      ? {
          text: t("terminalPane.sessionEnded"),
          why: t("terminalPane.theProcessExitedNothingIs"),
        }
      : !started
        ? {
            text: t("terminalPane.noSessionYet"),
            why: t("terminalPane.tervinAskedForASession"),
          }
        : noBlocks
          ? { text: t("terminalPane.notRecordingCommands"), why: noBlocks }
          : unplaced
            ? { text: t("terminalPane.somePromptMarks"), why: unplaced }
            : backendId && far?.state === "set_up"
            ? { text: t("farshell.seeing"), why: farShellReason(backendId) ?? "" }
            : {
                text: t("terminalPane.shellIntegrationOn"),
                why: t("terminalPane.tervinsHookIsLoadedHere"),
              };

  const facts = [shell, transport, seeing.text];
  // What the window is watching, never a total: `blocks` is a filtered query and there is
  // no per-pane count anywhere to defend one with.
  if (running > 0) facts.push(t("terminalPane.running", { running }));
  // The path in full, and what it is to the open project: the branch is read only inside
  // it, so "outside the project" is also why a pane draws no branch.
  const directory = railDirectory(cwd || null, projectRoot, remote);
  const whereTitle = [
    directory.title || cwd,
    facts.join(" · "),
    seeing.why,
    transport === "remote"
      ? t("terminalPane.thisPaneReachesBeyondThis")
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const isolation = isolationOf(thread);
  const mode = modeOf(thread);
  // The agent's own commands still running, counted rather than drawn (spec 049, Q6).
  const agentRuns = useSyncExternalStore(subscribeHistory, agentBlocks);
  const commands = threadId ? runningAgentCommands(agentRuns, new Set([threadId])) : 0;
  const agent = (() => {
    if (!thread) return null;
    const { note, enforceable } = agentNote(thread, pending);
    return {
      name: thread.runtimeId,
      state: agentGlyph(thread, pending),
      observed: !enforceable,
      commands,
      isolation: isolation?.tier ?? null,
      title: [
        note,
        mode ? t("terminalPane.mode", { name: mode.name, description: mode.description }) : null,
        isolation ? `${isolation.note.claim}\n${isolation.note.detail}\n${isolation.path}` : null,
        t("terminalPane.isRunningInThisPane", { runtimeId: thread.runtimeId, title: thread.title }),
      ]
        .filter(Boolean)
        .join("\n"),
      onOpen: () => useWorkspace.getState().revealPaneThread(paneId),
    };
  })();

  const branch = repo
    ? {
        // A detached HEAD has no branch, and a fresh `git init` has one nothing has
        // committed to: both are states, and neither is "Tervin has not looked".
        name: repo.detached ? t("sideTab.detached") : (repo.branch ?? t("terminalPane.noBranch")),
        ahead: repo.ahead,
        behind: repo.behind,
        operation: repo.operation_in_progress ?? null,
        title: gitRailTitle(repo),
      }
    : null;

  return (
    <>
    <PaneHeader
      {...head}
      programStatus={
        <>
          {agentPaused && (
            <span data-testid="pane-head-agent-paused" title={t("pane.agentPaused.title")}>
              {t("pane.agentPaused")}
            </span>
          )}
          {externalStatus && (
            // An outside tool's claim, under its name as the host recorded it, never as
            // Tervin's. The name leads and the line is cut at the end, so a narrow pane
            // loses the claim before it loses who made it.
            <span
              data-testid="pane-head-external-status"
              className="min-w-0 truncate"
              title={t("pane.head.externalStatus", externalStatus)}
            >
              {t("pane.head.externalStatus", externalStatus)}
            </span>
          )}
          {programStatus && (
            // The program's own claim (OSC 7501), marked as its own: a glyph and a word, and
            // no motion, because Tervin cannot see whether it is true.
            <span data-testid="pane-head-status" data-program-status={programStatus}>
              {programStatusLabel(programStatus)}
            </span>
          )}
          {(heldAt || shared) && (
            <span
              data-testid="pane-head-tmux-size"
              className="min-w-0 truncate"
              title={heldAt ? t("tmux.held.why", { size: heldAt }) : t("tmux.shared.why")}
            >
              {heldAt ? t("tmux.held", { size: heldAt }) : t("tmux.shared")}
            </span>
          )}
          <PaneContributed paneId={paneId} />
          {far?.state === "unreported" && far.canSetUp && !exited && !altScreen && (
            <Button
              size="xs"
              variant="outline"
              className={WELL_BUTTON}
              data-testid="far-shell-offer"
              aria-expanded={settingUp}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setSettingUp(!settingUp)}
            >
              {t("farshell.offer")}
            </Button>
          )}
        </>
      }
      where={where}
      whereTitle={whereTitle}
      branch={branch}
      runsIn={runsIn}
      // Only a request Tervin is holding: an observed one has not paused the agent, and a
      // badge saying it waits would present an observation as a gate.
      waiting={approvalsForThread(pending, threadId).some((r) => r.interceptable)}
      agent={agent}
      broadcast={broadcast}
      // Off by default, each under its own switch. Drawn in the pane with the keyboard, because every
      // readout is about the session in front of you.
      readouts={chrome && active && readoutsOn ? chrome.readouts(paneId) : null}
    />
    {settingUp && backendId && (
      <FarShellPanel
        backendId={backendId}
        onClose={() => {
          setSettingUp(false);
          focusPane(paneId);
        }}
      />
    )}
    </>
  );
}

/** A button on a strip inside the pane: the terminal's own ink and edge, not the page's. */
const WELL_BUTTON =
  "border-terminal-border bg-transparent text-terminal-foreground hover:border-primary hover:bg-transparent hover:text-primary dark:border-terminal-border dark:bg-transparent dark:hover:bg-transparent";

/**
 * The mark a pane wears while a broadcast is writing to it.
 *
 * Drawn by every member, which is the exit criterion of `08-input-parity.md` 08.2 and
 * also the whole safety story: keystrokes are going to shells the user is not looking at,
 * and there is no gate under this — Tervin Rules classify commands a *shell* reports, and
 * a keystroke is not a command yet. So the interface is not a convenience here, it is the
 * mechanism.
 *
 * An accent hairline and a label, in the register of `ConnectionStrip`: no dot, no
 * animation, nothing that pulses. A mode that stays on for minutes at a time cannot be
 * announced by movement without becoming something people learn to stop seeing.
 *
 * `role="status"` only in the focused pane. The label is identical in every member, so a
 * live region per pane would announce the same sentence three times on one keypress; the
 * pane with focus is the one whose user is typing, and it says it once.
 */
function BroadcastStrip({
  label,
  announce,
  top,
}: {
  label: string;
  announce: boolean;
  top: number;
}) {
  return (
    <div
      data-testid="broadcast-strip"
      className="well-strip well-mark"
      role={announce ? "status" : undefined}
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        // Over the sticky header rather than under it: this one is about what is
        // happening to the shell, and that outranks a reminder of what produced the
        // output on screen.
        zIndex: 7,
        borderBottom: "1px solid var(--primary)",
        color: "var(--terminal-foreground)",
        // A label, not a control. Clicks belong to the terminal underneath, and the way
        // out of the mode is the chord or the palette entry that put it on.
        pointerEvents: "none",
      }}
    >
      <span className="min-w-0 truncate">{label}</span>
    </div>
  );
}

/**
 * What the pane says while it is reading input it does not echo.
 *
 * A capture that stops without saying so is a capability claim in reverse: Tervin would
 * be quietly not saving this pane's screen, quietly not fanning its keystrokes out, and
 * quietly not keeping what was pasted into it, and the only way to find out would be to
 * miss one of them later. So the sentence states the observation first — a password
 * prompt is what an unechoed read *is*, and Tervin can see the read rather than the
 * program's intent — and then names what it changes, in the order a person would notice.
 *
 * Written as an observation for a second reason. This does not catch everything: a
 * program that reads a password in raw mode and draws its own masking clears `ICANON`
 * too, and reads here as an ordinary full-screen program. The strip claims that this
 * read is not echoed, which is exactly what was observed, and nothing about passwords in
 * general.
 *
 * Amber and a hairline, in `BroadcastStrip`'s register: no dot, no pulse, nothing that
 * moves. A prompt is answered in seconds and an animation on it would be a flash.
 *
 * `role="status"` only in the focused pane, for the reason `BroadcastStrip` gives — with
 * the stronger version of it here, since the person at the keyboard is the one the
 * sentence is for.
 */
function SecureInputStrip({ announce }: { announce: boolean }) {
  return (
    <div
      data-testid="secure-input-strip"
      className="well-strip well-mark"
      role={announce ? "status" : undefined}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        // Above the broadcast strip's own layer, because when both are up this one is
        // the reason the other has stopped delivering.
        zIndex: 8,
        // The same amber the pane's own border wears while this is up, so the strip and
        // the edge it explains are one mark rather than two colours.
        borderBottom: "1px solid var(--terminal-foreground)",
        color: "var(--terminal-foreground)",
        // A label, not a control. The way out of it is to answer the prompt.
        pointerEvents: "none",
      }}
    >
      <span className="min-w-0 truncate">{SECURE_INPUT_LABEL()}</span>
    </div>
  );
}

/**
 * The sentence the strip carries.
 *
 * Exported so a test asserts the words rather than a `data-testid`, and so the sentence
 * has one home: it is repeated nowhere, and the rail's own version of it — the store's
 * `BROADCAST_SECURE_INPUT_NOTICE` — is about a different subject and says so differently.
 */
export const SECURE_INPUT_LABEL =
  () => t("terminalPane.readingInputItDoesNot");

/**
 * What vi-mode scrollback is doing, and how to get out of it.
 *
 * A mode that swallows every unmodified key must be visible for as long as it is on, and
 * this is the whole of that: the position, what is being selected, and the keys. The
 * legend is not decoration — the mode's keys are vi's rather than the keymap's, so they
 * are in no reference sheet and in no settings editor, and a strip that named only the
 * mode would be an interface saying "your keyboard now means something else" and
 * stopping there.
 *
 * On the bottom edge, where vi puts its own status line and where `/` belongs. It covers
 * the last row rather than taking one, for the reason `BehindStrip` gives below: the
 * terminal's row count is what the shell was told, and reflowing a running program to
 * make space for a hint is not a trade to make.
 *
 * No `role="status"`, and the same reason as `BehindStrip`: the label carries a line
 * number that changes on every motion, so a polite live region would queue an
 * announcement per keystroke. The field, which is the one thing here that takes the
 * keyboard, names itself instead.
 */
function ScrollbackStrip({
  view,
  pattern,
  inputRef,
  onPattern,
  onSubmit,
  onCancel,
}: {
  view: ScrollbackView;
  pattern: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPattern: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  // The mode walks the grid, and a finished command is a card above it (spec 049, Q3).
  const keymap = useKeymap();
  const finished = [keymap.keysFor("block.prev"), keymap.keysFor("block.next")].filter(Boolean).join(" ");
  return (
    <div
      className="well-strip well-mark min-w-0 gap-2"
      data-testid="scrollback-strip"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 6,
        borderTop: "1px solid var(--primary)",
        // No `color` here, unlike the two marks on the top edge. This bar has two
        // registers in it — where the cursor is, and what the keys do — and it took the
        // secondary ink for both and then dropped the legend to 75% opacity to separate
        // them again. A colour multiplied by an opacity is a colour nothing measured. So
        // both take `.well-strip`'s own ink.
      }}
    >
      <span className="tabular-nums" data-testid="scrollback-label">
        {view.label}
      </span>

      {view.searching ? (
        <>
          {/* The prompt character vi uses, so the field is recognised rather than read. */}
          <span aria-hidden="true">/</span>
          <input
            ref={inputRef}
            className="min-h-0 min-w-0 flex-1"
            aria-label={t("terminalPane.searchScrollback")}
            value={pattern}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => onPattern(e.target.value)}
            onKeyDown={(e) => {
              // Answered here rather than by the window handler, which the field is
              // deliberately invisible to while it holds the keyboard. Escape puts the
              // field away and leaves the mode on — the mode's own exit is Escape at the
              // terminal, one key later.
              if (e.key === "Enter") {
                e.preventDefault();
                onSubmit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onCancel();
              }
            }}
            style={{
              minWidth: 0,
              // No border, and no `outline: none` either. The border goes because the
              // strip is the field's frame and a box drawn inside a 22px bar would be a
              // second one; the outline suppression goes because this is a control that
              // takes the keyboard, and hiding the one mark that says so left the mode's
              // most consequential field — every unmodified key belongs to it while it
              // is up — with nothing at all to distinguish it from the label beside it.
              // The ring it now takes is `--primary`, from the `.well-strip` rule in
              // `tervin/terminal.css`, because it is read against the well.
              border: "none",
              background: "transparent",
              // The one thing that has to be said about the box rather than the ink.
              // `input` in `tervin/app.css` is padded `10px 12px` for a form field, which in
              // this bar is 35px of control in a 22px line — the strip had no height of
              // its own, so opening the field grew it to 41px and the comment above
              // about "a 22px bar" was describing a bar that only existed while nobody
              // was searching. `.well-mark` pins the height now, so the padding goes.
              padding: 0,
              // What is being typed, so the well's text colour rather than the strip's
              // secondary one — and the well's rather than the page's, because this
              // field is drawn on the well.
              color: "var(--terminal-foreground)",
              // The face comes down from `.well-mark` through `font: inherit`; only the
              // size is set here, because the element rule pins that at 12.5px
              // and a field in this bar is the same 12px as the label beside it.
              fontSize: "12px",
            }}
          />
          {view.missed !== null && (
            <span data-testid="scrollback-missed">{t("terminalPane.noMatchFor", { missed: view.missed })}</span>
          )}
        </>
      ) : (
        // The keys, because they are the mode and nothing else in the product lists them.
        <span className="min-h-0 min-w-0 flex-1 truncate">{t("terminalPane.hjklMoveWBWords")}{finished && ` ${t("terminalPane.finishedCommands", { finished })}`}
        </span>
      )}
    </div>
  );
}

/**
 * How far the viewport is from the live end, and the way back.
 *
 * WHAT THIS IS NOT: a scroll lock. Holding position while output streams needs no
 * mechanism of Tervin's — xterm advances the view only when the view is already at the
 * bottom — so a control offering to "lock" it would be a switch with nothing behind it,
 * which is the thing the honesty rule exists to refuse. What was actually missing is
 * this: at the bottom of a fast log there is no way to tell a paused screen from a
 * finished one, and no way back except dragging. The strip answers both.
 *
 * Absolutely positioned inside the pane surface, like the sticky header above it and the
 * connection strip below — `DESIGN.md`'s Layout section refuses a fixed-position element
 * over terminal output, and over the last row is where a jump-to-bottom has to be to
 * mean anything.
 * It covers a row rather than taking one: the terminal's row count is what the shell was
 * told, and reflowing a running program to make space for a hint is not a trade to make.
 *
 * No `role="status"`. The count changes with every frame of arriving output, and a polite
 * live region would queue an announcement for each of them; the distance is carried in
 * the button's accessible name instead, where it is read once, when it is reached.
 */
/**
 * The sentence a full-screen program's arrival is owed, and the one that says how it ends.
 *
 * Two bars below the grid, and they carry two different claims on purpose.
 * The upper one is the state — Block capture is paused, because the program is painting
 * the whole grid and there are no prompt marks in what it paints — and it is drawn in the
 * well's accent, which is the one colour in this product that means *this concerns you*.
 * The lower one is the way out, in the grid's own face, because it is about the terminal
 * rather than about Tervin.
 *
 * **The escape row does not name a key**, and that is the whole of its honesty. `:q`
 * leaves `vim`, `q` leaves `less`, `Ctrl-C` leaves `top`, and Tervin knows which of them
 * is running only in the case where the shell's hook recorded the command that started —
 * which is not the same fact as which program currently holds the grid, because a program
 * can start another one. So the row says what Tervin observed and what will happen, and
 * leaves the keystroke to the person who chose the program.
 *
 * `command` is drawn when there is one and the bar simply narrows when there is not. It
 * is the command the Block recorded, labelled as that, so a reader can tell it apart from
 * a claim about the foreground process — which nothing here makes.
 *
 * Below the grid rather than over it, unlike the marks on the well's other edges: the last
 * row is where the program keeps its own command line.
 */
function AltScreenStrip({ command }: { command: string | null }) {
  return (
    <>
      <div
        className="well-strip well-mark min-w-0 flex-none gap-2"
        style={{
          gap: "8px",
          padding: "0 8px",
          // The accent, filled rather than outlined: this is the one moment the pane
          // stops doing something it does the rest of the time, and a hairline would put
          // it at the same weight as the bars that report where the scroll is.
          //
          // Ink out of the well and not out of the page, for the reason every mark in
          // here takes the well's material: in the light theme the page's ink is near-black
          // and this bar is drawn on a near-black rectangle.
          background: "var(--primary)",
          color: "var(--terminal)",
          borderTop: "1px solid var(--primary)",
        }}
        // A state that arrives on its own, so it is announced — but politely, and once.
        // A program claiming the grid is not an error and does not interrupt.
        role="status"
      >
        {command && (
          <span className="min-w-0 truncate" data-testid="alt-screen-command" title={command}>
            {command}
          </span>
        )}
        <span style={{ marginLeft: "auto", flex: "none" }} data-testid="alt-screen-paused">{t("terminalPane.recordingIsPausedThisProgram")}</span>
      </div>
      <div
        className="well-strip well-mark min-w-0 flex-none gap-2"
        style={{ padding: "0 8px", borderTop: "1px solid var(--terminal-border)" }}
        aria-hidden="true"
      >
        {/* The bar above it is the news and this is the standing explanation under it.

            Two claims in one clause each, where it used to be two sentences: nothing is
            gated while a program holds the grid, and the state ends. Both had to survive
            the shortening — the first is what Tervin is *not* doing and the second is the
            way out — and so did the property the sentence was written for, which is that
            it names neither a key nor a program. "It goes" is the alternate screen, and
            that is as specific as this row is allowed to be. */}
        <span className="min-w-0 truncate" data-testid="alt-screen-escape">{t("terminalPane.nothingIsInterceptedWhileThis")}</span>
      </div>
    </>
  );
}

function BehindStrip({ behind, onJump }: { behind: number; onJump: () => void }) {
  const distance = describeBehind(behind);
  return (
    <div
      className="well-strip flex min-w-0 items-center gap-2"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 6,
        gap: "8px",
        padding: "6px 8px",
        alignItems: "center",
        justifyContent: "flex-end",
        borderTop: "1px solid var(--terminal-border)",
      }}
    >
      <span className="text-[12px] tabular-nums" data-testid="scroll-behind">
        {distance}
      </span>
      <Button variant="outline" className={WELL_BUTTON} onClick={onJump} aria-label={t("terminalPane.jumpToBottom", { distance })}>{t("terminalPane.jumpToBottom2")}</Button>
    </div>
  );
}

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
  /** What Reconnect would run, or null where this window no longer has it. */
  command: string | null;
  onReconnect: () => void;
}) {
  return (
    <div
      className="well-strip flex min-w-0 items-center gap-2"
      // Along the bottom, over the output rather than pushing it: the terminal's row
      // count is what the shell was told, and taking a row away would reflow it.
      //
      // A well strip and not a page panel, even though the session behind it has
      // ended: it is drawn inside the well's border, over whatever the last screen left
      // there, and in the light theme a page fill would put a light slab in the middle of the
      // dark rectangle. What ended is not a reason for the well to stop being the well.
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 6,
        gap: "10px",
        padding: "8px 10px",
        borderTop: "1px solid var(--terminal-border)",
      }}
      role="status"
    >
      <span className="size-1.5 flex-none rounded-full bg-terminal-foreground" aria-hidden="true" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ gap: "2px", minWidth: 0 }}>
        <span style={{ fontSize: "12.5px" }}>
          {connecting ? t("terminalPane.connecting") : t("terminalPane.disconnected")}
        </span>
        <span className="text-[12px]" style={{ textWrap: "pretty" }}>
          {command === null
            ? COMMAND_GONE()
            : connecting
              ? connectingDetail(command)
              : disconnectedDetail(command, exitCode)}
        </span>
      </div>
      {!connecting && command !== null && (
        <Button variant="outline" className={WELL_BUTTON} onClick={onReconnect}>{t("terminalPane.reconnect")}</Button>
      )}
    </div>
  );
}

/**
 * What a pane says when this window can no longer reach the process holding it.
 *
 * Deliberately not `ConnectionStrip`, and none of its words. That one reports an exit —
 * a process that finished, with a status Tervin watched it finish with — and offers to
 * run the command again. Neither is true here: nothing was observed exiting, and the
 * first thing to try is not a second copy of the command but finding out whether the
 * first is still going.
 *
 * So there are two actions and the order is the argument. **Reattach** asks a supervisor
 * whether it still has this session; the answer is a fact, and all three of its possible
 * answers are useful. **New session** is the same thing `ConnectionStrip` offers, kept
 * second and worded so nobody presses it thinking it recovers anything — a pane whose
 * supervisor is merely unreachable may have a shell in it still, and starting another
 * puts two builds in one directory.
 *
 * Amber rather than red, and no animation: this is a state that can last minutes while
 * somebody starts a daemon in another window, and a pane that pulsed at them the whole
 * time would be a pane they learn to stop reading.
 */
/**
 * What a tmux control-mode pane wears when its stream has ended.
 *
 * The claim is the supervisor-lost one — this window stopped seeing the session,
 * nothing exited — but the offer differs, because the session's continued existence
 * is tmux's whole design rather than a hope: the way back is another attach, and
 * Connections is where that lives.
 */
function ControlModeEndedStrip({ reason }: { reason: string }) {
  const setConnections = useWorkspace((s) => s.setConnections);
  return (
    <div
      className="well-strip flex min-w-0 items-center gap-2"
      data-testid="control-mode-ended"
      // The same geometry as `SupervisorLostStrip`, for the same reason: along the
      // bottom, over the output rather than pushing it.
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 6,
        gap: "10px",
        padding: "8px 10px",
        borderTop: "1px solid var(--terminal-border)",
      }}
      role="status"
    >
      <span className="size-1.5 flex-none rounded-full bg-terminal-foreground" aria-hidden="true" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ gap: "2px", minWidth: 0 }}>
        <span style={{ fontSize: "12.5px" }}>{t("terminalPane.controlModeEnded")}</span>
        <span className="text-[12px]" style={{ textWrap: "pretty" }}>
          {t("terminalPane.nothingAboveIsUpdating", { reason, ended: t("tmux.ended") })}
        </span>
      </div>
      <Button variant="outline" size="sm" className={WELL_BUTTON} onClick={() => setConnections(true)}>{t("terminalPane.connections")}</Button>
    </div>
  );
}

/**
 * What a pane on another machine wears when its connection has ended.
 *
 * The sentence is `hostLost`'s and claims nothing about the shell: unlike a tmux on this
 * machine, the far one may have gone with a restart nobody here saw. A shell kept there is
 * reached again from here; a Task's run is reached from its card, where the run is.
 */
function HostLostStrip({ paneId, host, lost }: { paneId: string; host: string; lost: string }) {
  const kept = useWorkspace((s) => s.panes[paneId]?.tmuxCc?.kept ?? null);
  const reaching = useWorkspace((s) => kept !== null && s.reachingShells.includes(kept));
  const again = useWorkspace((s) =>
    s.panes[paneId]?.tmuxCc?.tmuxId ? "tmux.host.lost" : "host.lost.task",
  );
  return (
    <div
      className="well-strip flex min-w-0 items-center gap-2"
      data-testid="host-lost"
      // The same geometry as `SupervisorLostStrip`, for the same reason.
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 6,
        gap: "10px",
        padding: "8px 10px",
        borderTop: "1px solid var(--terminal-border)",
      }}
      role="status"
    >
      <span className="size-1.5 flex-none rounded-full bg-terminal-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-[12px]" style={{ textWrap: "pretty" }}>
        {kept ? lost : `${lost} ${t(again)}`}
      </span>
      {kept && (
        <Button
          variant="outline"
          size="sm"
          className={WELL_BUTTON}
          disabled={reaching}
          onClick={() =>
            void useWorkspace
              .getState()
              .reconnectShell(host, kept, paneGrid(paneId) ?? { cols: 80, rows: 24 })
          }
        >
          {t(reaching ? "host.reconnecting" : "host.reconnect")}
        </Button>
      )}
    </div>
  );
}

/** A reason the host wrote as a clause, closed so the sentence after it does not run on from it. */
const asSentence = (reason: string) => (/[.!?]$/.test(reason) ? reason : `${reason}.`);

function SupervisorLostStrip({
  reason,
  connecting,
  hostCommand,
  onReattach,
  onNewSession,
}: {
  reason: string;
  connecting: boolean;
  /**
   * What New session would run on a pane that reached another host, null where this window no
   * longer has it, and absent on a local pane, whose new session is a shell.
   */
  hostCommand?: string | null;
  onReattach: () => void;
  onNewSession: () => void;
}) {
  return (
    <div
      className="well-strip flex min-w-0 items-center gap-2"
      data-testid="supervisor-lost"
      // The same geometry as `ConnectionStrip`, and the same well material for the same
      // reason: along the bottom, over the output rather than pushing it, because the
      // terminal's row count is what the shell was told.
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 6,
        gap: "10px",
        padding: "8px 10px",
        borderTop: "1px solid var(--terminal-border)",
      }}
      role="status"
    >
      <span className="size-1.5 flex-none rounded-full bg-terminal-foreground" aria-hidden="true" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ gap: "2px", minWidth: 0 }}>
        <span style={{ fontSize: "12.5px" }}>
          {connecting ? t("terminalPane.startingANewSession") : t("terminalPane.supervisorUnreachable")}
        </span>
        <span className="text-[12px]" style={{ textWrap: "pretty" }}>
          {connecting
            ? t("terminalPane.whateverWasRunningHereIs")
            : t("terminalPane.nothingAboveIsUpdatingThe", { reason: asSentence(reason) }) +
              (hostCommand === null
                ? `. ${COMMAND_GONE()}`
                : t("terminalPane.newSessionLeavingWhateverWas", { hostCommand: hostCommand === undefined ? t("terminalPane.startsAFreshShell") : t("terminalPane.runs", { hostCommand }) }))}
        </span>
      </div>
      {/* Withdrawn rather than disabled while a spawn is in flight. A greyed button with
          nothing beside it to say why is the silent dead end DESIGN.md rejects, and the
          line above has already changed to say what is happening. */}
      {!connecting && (
        <>
          <Button variant="outline" className={WELL_BUTTON} onClick={onReattach}>{t("terminalPane.reattach")}</Button>
          {hostCommand !== null && (
            <Button variant="outline" className={WELL_BUTTON} onClick={onNewSession}>{t("terminalPane.newSession")}</Button>
          )}
        </>
      )}
    </div>
  );
}

/** Said in place of Reconnect, on a remote pane with nothing left that reaches its host. */
const COMMAND_GONE =
  () => t("terminalPane.tervinNoLongerHasThe");

/**
 * What ended, and what Reconnect would actually do.
 *
 * The second sentence is the honest half and it is worded to be unmistakable: the
 * command runs again, which starts a *new* session. Nothing is restored, resumed or
 * recovered — those words are all wrong here and one of them would be believed.
 */
function disconnectedDetail(command: string, exitCode: number | null): string {
  const ended =
    exitCode === null
      ? t("terminalPane.ended", { command })
      : t("terminalPane.exitedWithStatus", { command, exitCode });
  return t("terminalPane.reconnectRunsItAgain", { ended, nEWSESSION: NEW_SESSION() });
}

function connectingDetail(command: string): string {
  return t("terminalPane.runningAgain", { command, nEWSESSION: NEW_SESSION() });
}

/**
 * What running `ssh` a second time gets you, and what it does not. The end of the connection
 * was seen; what became of the shell on the host was not (#488).
 */
const NEW_SESSION =
  () => t("terminalPane.aNewShellOnThe");

/**
 * What the pane's menu offers to do to the layout, each through `runAction` and under the
 * keymap's own label. Only where a Terminal surface handed down its chrome: the quick
 * window's pane has no tab to split, zoom, move or close in.
 */
const PANE_MENU_ACTIONS = [
  "pane.split.right",
  "pane.split.down",
  "pane.tab.new",
  "pane.zoom",
  "pane.detach",
  "pane.float",
  "pane.dock.right",
  "pane.window",
  "pane.close",
];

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
  const chrome = useContext(PaneChromeContext);
  const windows = useOtherWindows(true);
  const keymap = useKeymap();
  // A second right-click can replace the menu before the first status comes back.
  const [enabledFor, setEnabledFor] = useState<ContextMenuState | null>(null);
  useEffect(() => {
    let current = true;
    api.ctlStatus().then(
      ({ enabled }) => {
        if (current && enabled) setEnabledFor(state);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [state]);

  const items: {
    label: string;
    run: () => void;
    disabled?: boolean;
    /** Why a row is dim, on the row. A dim row with no reason is an instant reject. */
    note?: string;
    /**
     * The key that does the same thing, drawn on the row.
     *
     * Asked for from the running app, and the three that have one are the three a reader
     * arrives already expecting: copy, paste and select all. They are written here rather
     * than read from the keymap because none of them is *in* the keymap. ⌘C and ⌘V are
     * deliberately unbound so they fall through to the platform, which is exactly why
     * they work, and `keymap.ts` argues that. A `keysFor` lookup would answer null for
     * all three and the rows would carry nothing.
     */
    chord?: string;
  }[] = [
    {
      label: t("terminalPane.copy"),
      disabled: !state.selection,
      // Why it is dim, and it is never obvious from the menu: the right-click that opened
      // this did not clear the selection, so a reader who has nothing selected sees a dim
      // Copy and no account of what would make it live. `absent` is the second reason and
      // arrived with form B: the press landed on a card with no rows drawn under it, and
      // saying "nothing selected" there would send the reader looking for a selection they
      // cannot make.
      note: !state.selection ? (state.absent ?? t("terminalPane.nothingSelected")) : undefined,
      chord: formatChord("mod+c"),
      run: () => {
        // Answered rather than fired and forgotten. This was
        // `void navigator.clipboard.writeText(...)` with no rejection handler, and it is
        // the reported bug: WebKit refuses that call when the gesture has been lost, the
        // rejection went nowhere, and the menu closed looking exactly as it does on
        // success. `copyText` tries the synchronous route as well, and says.
        void copyText(state.selection, state.covered).then((wrote) => {
          if (wrote === false) s.pushNotice(t("pane.copy.refused"));
        });
      },
    },
    {
      label: t("terminalPane.paste"),
      chord: formatChord("mod+v"),
      run: () => {
        pasteClipboard(paneId);
      },
    },
    {
      label: t("terminalPane.selectAll"),
      chord: formatChord("mod+a"),
      disabled: state.absent !== null,
      note: state.absent ?? undefined,
      // All of what was pressed on, which under form B is one finished Block rather than
      // the whole session when the press landed in a card. Selecting the live buffer from
      // a card's menu would be a different pane's worth of text than the one pointed at.
      run: () => selectAllUnder(paneId, state.blockId),
    },
  ];

  if (state.joinable) items.splice(1, 0, { label: t("pane.copy.joined"), run: () => copyJoined(paneId) });

  // Only when the pointer landed on a recognised kind. A "Select word" here would name
  // what a double-click already does, and a "Select line" what a triple-click does; the
  // rung worth a control is the one with no gesture of its own.
  if (state.span?.expansion.kind) {
    items.push({
      label: t("terminalPane.select", { kind: KIND_NOUNS[state.span.expansion.kind] }),
      // Back onto the terminal the span was taken from. The span's row is that buffer's
      // coordinate and means something else entirely in any other one.
      run: () => selectSpan(terminalIn(paneId, state.blockId), state.span!),
    });
  }

  if (state.link) {
    items.unshift({
      label: state.link.hint,
      run: () => void activateLink(state.link!, paneId, actions),
    });
    // The way out of Tervin, for the files the panel is the wrong window for. A left
    // click now opens a path in the panel, which is right for the source files agents
    // mostly print and wrong for an image or a PDF, and only the reader knows which this
    // is. Second rather than first: the press with no menu behind it stays the common
    // one, and this is the deliberate one.
    const link = state.link;
    if ((link.kind === "file" || link.kind === "stack-frame") && link.path && !s.panes[paneId]?.remote) {
      const cwd = s.panes[paneId]?.cwd ?? ".";
      const absolute = link.path.startsWith("/")
        ? link.path
        : `${cwd.replace(/\/$/, "")}/${link.path.replace(/^\.\//, "")}`;
      items.splice(1, 0, {
        label: t("terminalPane.openWithDefaultApplication"),
        run: () => void openThroughHost(absolute, actions),
      });
      items.splice(1, 0, {
        label: t("pane.link.openInEditor"),
        run: () => void openThroughHost(absolute, actions, false, linkPosition(link)),
      });
      // The quick terminal's window has no tabs, and nowhere to draw one.
      if (s.tabs.length > 0) {
        items.splice(1, 0, {
          label: t("viewer.split"),
          run: () => openFileInSplit(absolute, linkPosition(link).line ?? undefined),
        });
      }
    }
  }

  if (state.selection) {
    items.push({
      label: t("terminalPane.sendSelectionToAgent"),
      run: () => {
        handOver({ kind: "selection", text: state.selection });
      },
    });
  }

  items.push(
    { label: t("terminalPane.searchInThisPane"), run: () => s.setSearch(true) },
    // The visible route to a rename whose gesture is a double-click on the header.
    // `setPaneTitle` had been in the store with no interface at all, so a pane was
    // `pane 1` for as long as it existed; the header names it, this names the header.
    { label: t("terminalPane.renamePane"), run: () => s.setRenamingPane(paneId) },
    { label: t("terminalPane.clearTerminal"), run: () => clearPane(paneId) },
    {
      label: t(paneMouseKept(paneId) ? "pane.mouse.give" : "pane.mouse.keep"),
      run: () => togglePaneMouse(paneId),
    },
  );

  if (chrome) {
    for (const id of PANE_MENU_ACTIONS) {
      items.push({
        label: DEFAULT_BINDINGS.find((b) => b.id === id)!.label,
        // The chord in force, read here because these rows are in the keymap, unlike Copy
        // and Paste above. Unbound, the row carries no key cap rather than a stale one.
        chord: keymap.keysFor(id) ?? undefined,
        run: () => void chrome.act(paneId, id),
      });
    }
    // The keyboard and pointer twin of dropping this pane on a tab in the strip (spec 051,
    // US5 AS4 and US6): one row per other tab, under the name the strip shows it by.
    const home = s.tabs.find((tab) => tab.root && listPanes(tab.root).includes(paneId));
    for (const tab of stripTabs(s)) {
      if (tab.id === home?.id || !tab.root) continue;
      items.push({
        label: t("terminalPane.movePaneToTab", { tabDisplayTitle: tabDisplayTitle(tab, s.panes) }),
        run: () => s.movePaneToTab(paneId, tab.id),
      });
    }
    for (const other of windows) {
      items.push({
        label: t("windowMove.pane.to", { window: windowName(other) }),
        run: () => void sendToWindow([{ paneId }], other.label),
      });
    }
  }

  if (enabledFor === state) {
    items.push({
      label: t("pane.attachScreen"),
      run: async () => {
        const term = terminalIn(paneId, null);
        const backendId = backendPaneId(paneId);
        if (!term || !backendId) {
          s.pushNotice(t("pane.attachScreen.noTerminal"));
          return;
        }
        try {
          await attachScreen(backendId, term);
          s.pushNotice(t("pane.attachScreen.done"));
        } catch (error) {
          s.pushNotice(describeError(error));
        }
      },
    });
  }
  // Not behind the switch's answer above: what was given can always be taken back.
  const shared = backendPaneId(paneId);
  if (shared && screenIsShared(shared)) {
    items.push({
      label: t("pane.takeScreenBack"),
      run: () =>
        void takeScreenBack(shared).then(
          (taken) => s.pushNotice(t(taken ? "pane.takeScreenBack.done" : "pane.takeScreenBack.late")),
          (error) => s.pushNotice(describeError(error)),
        ),
    });
  }

  return (
    <div
      className="overlay-surface"
      role="menu"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        // Nudged inside the viewport so a menu near an edge stays reachable.
        left: Math.min(state.x, window.innerWidth - 240),
        // 32px a row, as the rows below are drawn, and 8px of padding.
        top: Math.max(0, Math.min(state.y, window.innerHeight - items.length * 32 - 8)),
        minWidth: 220,
        padding: "4px 0",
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
          className="flex min-w-0 items-center gap-2 truncate"
          style={{
            width: "100%",
            // The default control height: a menu item is a control.
            height: "32px",
            padding: "0 13px",
            gap: "6px",
            fontSize: "12.5px",
            color: item.disabled ? "var(--muted-foreground)" : "var(--foreground)",
            textAlign: "left",
          }}
        >
          <span className="min-h-0 min-w-0 flex-1 truncate">{item.label}</span>
          {/* Drawn in the row rather than left to the `title`, which a browser does not
              show over a disabled control at all: hit-testing skips it, so the one
              reader who needs the sentence is the one reader who cannot reach it. */}
          {item.note && (
            <span className="min-w-0 truncate text-[12px] text-muted-foreground" data-testid="pane-menu-note" style={{ flex: "none" }}>
              {item.note}
            </span>
          )}
          {/* After the note, so a dim row's reason is what sits nearest the label: the
              reason is why the row cannot be pressed and the chord is only how else to
              press it. Both can be on one row and the reason is the more urgent. */}
          {item.chord && (
            // `aria-hidden`, following the dock's own chord: a shortcut drawn on a row is
            // a pointer-and-eye affordance, and a screen reader announcing "Copy,
            // Command C" reads out a key the platform already announces. It also keeps
            // the row's accessible name the label alone, which is what every test and
            // every rotor looks it up by.
            <kbd data-testid="pane-menu-chord" aria-hidden="true" style={{ flex: "none" }}>
              {item.chord}
            </kbd>
          )}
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
      aria-label={t("terminalPane.confirmPaste")}
      onClick={onCancel}
      style={{ display: "grid", placeItems: "center", padding: "26px" }}
    >
      <div
        className="overlay-surface flex min-w-0 flex-col"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(560px, 96vw)", maxHeight: "70vh" }}
      >
        <div
          className="flex min-w-0 items-center gap-2"
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <span className="size-1.5 flex-none rounded-full bg-foreground" aria-hidden="true" />
          <strong className="text-[16px] font-semibold tracking-[-0.01em]">{t("terminalPane.pasteLines", { lines: paste.lines })}</strong>
        </div>

        <div style={{ padding: "16px", overflow: "auto" }}>
          <p className="text-[12px] text-muted-foreground" style={{ margin: 0, textWrap: "pretty" }}>
            {paste.reason}
          </p>
          <pre
            className="font-mono cursor-text select-text"
            style={{
              margin: "12px 0 0",
              padding: "10px",
              background: "var(--background)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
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
          className="flex min-w-0 items-center gap-2"
          style={{
            padding: "12px 16px",
            borderTop: "1px solid var(--border)",
          }}
        >
          <span className="min-h-0 min-w-0 flex-1 text-[12px] text-muted-foreground">{t("terminalPane.enablingBracketedPasteInYour")}</span>
          <Button variant="outline" onClick={onCancel}>{t("terminalPane.cancel")}</Button>
          <Button onClick={onConfirm} autoFocus>{t("terminalPane.paste")}</Button>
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
      aria-label={t("terminalPane.confirmOpeningAPathOutside")}
      onClick={onCancel}
      style={{ display: "grid", placeItems: "center", padding: "26px" }}
    >
      <div
        className="overlay-surface flex min-w-0 flex-col"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(560px, 96vw)", maxHeight: "70vh" }}
      >
        <div
          className="flex min-w-0 items-center gap-2"
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <span className="size-1.5 flex-none rounded-full bg-foreground" aria-hidden="true" />
          <strong className="text-[16px] font-semibold tracking-[-0.01em]">{t("terminalPane.openAPathOutsideThe")}</strong>
        </div>

        <div style={{ padding: "16px", overflow: "auto" }}>
          <p className="text-[12px] text-muted-foreground" style={{ margin: 0, textWrap: "pretty" }}>
            {request.reason}
          </p>
          <pre
            className="font-mono cursor-text select-text"
            style={{
              margin: "12px 0 0",
              padding: "10px",
              background: "var(--background)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              fontSize: "var(--font-mono-size)",
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
            }}
          >
            {request.path}
          </pre>
        </div>

        <div
          className="flex min-w-0 items-center gap-2"
          style={{
            padding: "12px 16px",
            borderTop: "1px solid var(--border)",
          }}
        >
          <span className="min-h-0 min-w-0 flex-1 text-[12px] text-muted-foreground">{request.at ? t("terminalPane.opensInTheEditorYou") : t("terminalPane.opensWithYourDefaultApplication")}</span>
          {/* Focus starts on Cancel, unlike the paste prompt: this dialog exists
              because the destination is somewhere it should not be, and a stray
              Return must not be the thing that opens it. */}
          <Button variant="outline" onClick={onCancel} autoFocus>{t("terminalPane.cancel")}</Button>
          <Button onClick={onConfirm}>{t("terminalPane.open")}</Button>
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
  actions?: LinkActions,
): Promise<void> {
  const cwd = useWorkspace.getState().panes[paneId]?.cwd ?? ".";
  const opener = await import("@tauri-apps/plugin-opener").catch(() => null);
  const pane = useWorkspace.getState().panes[paneId];
  const own = match.kind === "port" || (match.kind === "url" && ownMachineUrl(match.text));
  if (own && pane?.tmuxCc && pane.remote) {
    const host = pane.sshProfile ?? "";
    useWorkspace.getState().pushNotice(t("host.link.localhost", { host }));
    return;
  }

  switch (match.kind) {
    case "url":
    case "port": {
      const url = match.kind === "url" ? match.text : `http://localhost:${match.port}`;
      if (!(await api.webLinkOpen(url))) await opener?.openUrl(url);
      return;
    }

    case "email":
      await opener?.openUrl(`mailto:${match.text}`);
      return;

    case "file":
    case "stack-frame": {
      if (!match.path) return;
      if (useWorkspace.getState().panes[paneId]?.remote) {
        useWorkspace.getState().pushNotice(t("pane.link.remoteFile"));
        return;
      }
      const absolute = match.path.startsWith("/")
        ? match.path
        : `${cwd.replace(/\/$/, "")}/${match.path.replace(/^\.\//, "")}`;
      // Into Tervin's file panel, which is the answer to the question the click asks:
      // an agent printed a path and the reader wants to see that file. It used to go to
      // the system handler, so following a stack frame out of a test run raised whatever
      // the OS had registered for `.ts` and put the file in front of the reader with
      // Tervin behind it. The panel is one keystroke from the pane it was clicked in and
      // is already the surface the file explorer opens into.
      //
      // The system handler is still reachable and is now chosen rather than assumed:
      // `Open with default application` on the same link's context menu. That is where a
      // `.png` or a `.pdf` should go, and the reader is the one who knows which it is.
      //
      // Unless the person chose an editor (#985). The host holds that choice and answers
      // `no_editor` without one, before it looks at the path. An editor that would not start
      // is said, and the file is still shown. A press with nowhere to ask goes to the panel.
      if (actions) {
        try {
          const at = linkPosition(match);
          const outcome = await api.openInEditor(absolute, at.line, at.column);
          if (outcome.kind === "needs_confirmation") {
            actions.confirm({ path: outcome.path, reason: outcome.reason, at });
          }
          return;
        } catch (e) {
          if (errorCode(e) !== "no_editor") actions.notice(describeError(e));
        }
      }
      useWorkspace.getState().setMarkdownFile(absolute);
      return;
    }

    case "commit":
    case "issue":
      // No unambiguous destination exists — the remote and issue tracker are
      // project-specific — so the reference is copied rather than guessed at. Recorded
      // like every other copy out of a pane, and before the write for the same reason.
      // This one says so, unlike the two above: a reference is copied because somebody
      // pressed a menu row for it, the row closes on the press, and a press that silently
      // did nothing is the reported bug in its other form.
      if ((await copyText(match.text)) === false) {
        useWorkspace.getState().pushNotice(t("pane.copy.refused"));
      }
      return;
  }
}

const linkPosition = (link: LinkMatch) => ({ line: link.line ?? null, column: link.column ?? null });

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
  at?: OpenConfirm["at"],
): Promise<void> {
  try {
    const outcome = await (at
      ? api.openInEditor(path, at.line, at.column, confirmed)
      : api.openPath(path, confirmed));
    if (outcome.kind === "needs_confirmation") {
      actions.confirm({ path: outcome.path, reason: outcome.reason, at });
    }
  } catch (e) {
    actions.notice(describeError(e));
  }
}

function applyAppearance(
  term: Terminal,
  cover: GridCover,
  a: Appearance,
  pane: { paletteId: string; fontFamily: string; fontSize: number },
): void {
  // The palette and the font travel separately from the record they usually come out of,
  // because a terminal profile can override either on one pane. Only the caller inside
  // React can see that, so it resolves and this applies. The background is the theme's
  // `--terminal`, which `toXtermTheme` reads off the root when it is called.
  const ground = term.options.theme?.background;
  Object.assign(term.options, terminalGround(toXtermTheme(findPalette(pane.paletteId)), a));
  if (term.options.theme?.background !== ground) retintCards(term);
  term.options.fontFamily = pane.fontFamily;
  term.options.fontSize = pane.fontSize;
  term.options.lineHeight = a.lineHeight;
  Object.assign(term.options, terminalLook(a));
  term.options.cursorStyle = a.cursorStyle;
  term.options.cursorBlink = a.cursorBlink;
  term.options.scrollback = a.scrollback;
  term.options.scrollOnUserInput = a.scrollOnInput;
  term.options.wordSeparator = a.wordSeparators;
  term.options.screenReaderMode = a.screenReaderMode;
  // In the same turn: xterm has just given a screen reader the rows as they are.
  cover.coverReader();
  setGridLigatures(term, a.gridLigatures);
}

export type { IViewportRange };
