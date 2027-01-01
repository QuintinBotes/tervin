/**
 * Workspace state.
 *
 * Terminal *content* is deliberately absent from this store. Scrollback lives
 * inside each xterm instance, which owns its own buffer and renderer; putting
 * bytes into React state would mean re-rendering on every frame of output. What
 * lives here is the small, slow-moving state the chrome renders from.
 */

import { create } from "zustand";
import * as api from "./api";
import { historyFromStored, pressUnderWay, withChanges, type SettingChange } from "./settingshistory";
import {
  DEFAULT_PALETTE_ID,
  RENAMED_PALETTES,
  findPalette,
  paletteExists,
  registerCustomPalettes,
  registerExtensionPalettes,
  EXTENSION_HANDLE,
  resolvePalette,
} from "../design/themes";
import type { TerminalPalette } from "../design/themes";
import { groundIsDark } from "../design/ground";
import {
  arrange,
  closePane as closePaneNode,
  detachPane as detachPaneNode,
  evenSizes,
  heir,
  leaf,
  listPanes,
  movePane,
  neighbour,
  nextPane as nextPaneOf,
  paneRects,
  panesInSight,
  prevPane as prevPaneOf,
  resizeSplit,
  resizeToward,
  setDividerPosition,
  splitPane,
  swapPanes,
  type ArrangePreset,
  type ColumnView,
  type DropEdge,
  type PaneDirection,
  type PaneNode,
  type SplitDirection,
} from "./panes";
import { beginPaneMove } from "./panemove";
import { clear as clearPasteHistory, record as recordPasteboardText } from "./pasteboard";
import {
  DEFAULT_DISCLOSURE,
  DISCLOSURE_KEY,
  parseDisclosure,
  type DisclosureLevel,
} from "./disclosure";
import {
  GHOSTTY_FIELDS,
  GHOSTTY_OFF,
  drawnWith,
  ghosttyFromStored,
  keptInTervin,
  keymapInForce,
  loadGhostty,
  ownAppearance,
  pick,
  refreshGhostty,
  storeUsed,
  type GhosttyField,
  type GhosttyHost,
  type GhosttyState,
} from "./ghostty";
import { changeRow, listChange, readRow, rowMoved, writeRow } from "./settingsrows";
import {
  KEY_CONTEXTS,
  type BindingOverrides,
  type CustomBinding,
  type KeyContext,
  type Keymap,
} from "./keymap";
import {
  buildSnapshot,
  conversationOf,
  fileOf,
  holdsNoTab,
  parseSnapshot,
  planRestore,
  isWindowSessionId,
  sessionIdFor,
  reachesHost,
  startsAgent,
  type AgentSession,
  type HeldCommand,
  type PaneContent,
  type SavedPane,
  type TabColour,
} from "./session";
import { movedTogether, pinnedFirst } from "./taborder";
import type { SuggestionAcceptKey } from "./suggest";
import { withinLook } from "./terminallook";
import {
  closedPane,
  closedTab,
  remembered,
  treeWithPane,
  REOPEN_WINDOW_MS,
  type ClosedArrangement,
} from "./reopen";
import {
  fromWorkspace,
  isLayoutId,
  newLayoutId,
  parseLayout,
  toTabs,
  type LaunchConfiguration,
  type SavedLayouts,
} from "./layouts";
import { chosenFolder, START_FOLDERS, type NewPlace } from "./startfolder";
import { asksFirst, byWindow, pinned, unsavable, withExtras, type LayoutExtras, type WindowOpening } from "./templates";
// Broadcast leaves a full-screen pane out, and that is xterm's fact, published there by
// `TerminalPane`; the set lives in a library module so the store imports no component.
import { isOnAltScreen } from "./altscreen";
import { joinBroadcast } from "./broadcasttabs";
// The direction is one-way and stays that way: `threadstate` imports `api` and nothing
// else, so the store may read it and it may never read the store.
import { deckGroup, threadStatus } from "./threadstate";
// The only sentences this file says that a reader is meant to read. Every other notice
// here is a literal at its call site, which is where the tree still keeps its copy —
// these two are in the catalogue because they are the reports the honesty rule requires
// about events the window could not keep, and `UNSHORTENABLE` is where that is recorded.
import { hostLost } from "./hostpane";
import type { LanguageChoice } from "./language";
import { t } from "./strings";
import { routeToTmux, tmuxPane } from "./tmuxtabs";
import { recordLayout } from "./layoutundo";
import {
  placedAgain,
  paneWords,
  placeWords,
  settled,
  shownTabs,
  spaceHere,
  stacked,
  type Aside,
  type Space,
} from "./spaces";
// `logfeed` follows the same rule, and the bound is its constant rather than one of this
// file's: the ring and the reason it is bounded belong together.
import { appendLogLine, type LogLine } from "./logfeed";
// Types only, and it has to stay that way: `steprunner` reads this store to answer a
// question and to report a run's progress, so a value imported from it here would be a
// cycle at runtime. `import type` is erased before the bundler sees it, and the two
// shapes below are the vocabulary the two modules have to agree on.
import type { ApprovalAnswer, StepRun } from "./steprunner";
import type { NewTaskFrom } from "./blocktask";
import type { OptionAsMeta } from "./optionmeta";
// Values, and that is safe where the line above is not: `runrecord` imports nothing at
// runtime, so this is a leaf rather than the other half of a cycle.
import {
  lastRunOf,
  originKey,
  runRecordsFromStored,
  withRunRecord,
  type LastRun,
} from "./runrecord";
// The toast list and its clock, written as a slice so the behaviour could be tested
// without the workspace behind it. It is spread into `create` below rather than restated
// here: what a toast is and how long it stays belongs in one module, and this file is the
// place it becomes part of the store the shell reads.
import { createToastSlice, type ToastSlice } from "./toasts";

/**
 * The surfaces the shell switches between, in the order the sidebar shows them.
 *
 * Nine, and `App.tsx`'s `SURFACES` is the one list that carries their labels, their order
 * and which four the sidebar draws above More. Spec 048 took the list from twelve to eight:
 * Specs is a view of Board ({@link BoardView}), Runs and the Ledger are views of History
 * ({@link HistoryView}), Overview is removed, Insights is `usage` and Debug is
 * `diagnostics`. Spec 010 added `graph`, under More, whose view is {@link GraphSurfaceView},
 * and spec 011 built `usage`, which was hidden until then.
 *
 * Nothing keys on a surface's position: the actions are `surface.<id>` and `keymap.ts`
 * binds ids, which is what lets a user who has already rebound one keep their chord while
 * the default moves.
 */
export type Surface =
  | "terminal"
  | "board"
  | "agents"
  | "review"
  | "history"
  | "graph"
  | "usage"
  | "diagnostics"
  | "settings";

/** What Board is showing: its columns of tasks, or the specs the Specs surface drew. */
export type BoardView = "tasks" | "specs" | "scf";

/**
 * What History is showing: what ran, what was launched, and what was decided. Prompt
 * search is the fourth, with no tab: the design draws three, and the palette opens it.
 */
export type HistoryView = "commands" | "runs" | "decisions" | "prompts";

/** The most checkpoints a window remembers, oldest dropped first: the pane's own card ceiling. */
const MAX_CHECKPOINTS = 2_000;

/** What Review is showing: the change sets, or one of the git views inside it (spec 013). */
export type ReviewView = "changes" | "graph" | "blame" | "stashes" | "rebase" | "checkpoints" | "launchpad" | "commit" | "compare" | "pull";

/** The checkout (null is the project's own) and file a git view was opened on. */
export interface ReviewAt {
  root: string | null;
  path: string | null;
}

/** What the Graph surface is showing: this window's agents, or the project's code (spec 053). */
export type GraphSurfaceView = "agents" | "code";

/**
 * Which picture the Agents view draws. `graph-layout.ts`'s `GraphView` is the same three, and
 * is not imported here because `lib` does not reach into `design`.
 */
export type FleetView = "trace" | "threads" | "roles";

/**
 * A layout mode: a surface, and what zone 4 does on it.
 *
 * Spec 15.7's point is that a mode is an *arrangement of the five zones* rather than a
 * screen of its own, so this table is the whole feature — two store writes per row, and
 * no component anywhere that only one mode uses. If a mode ever needs one, it is not a
 * mode. The value of writing it out is negative: it is what stops four layouts existing.
 *
 * **Per-mode geometry is deliberately absent.** One `listColumnWidth` is shared by
 * Agents, Review, History and the file explorer, and the reason is at `App.tsx:741-746`:
 * the layout does not jump when switching between them. The v3 build keeps five widths
 * apart — `paneW`, `drawerW`, `agentsW`, `reviewLeftW`, `reviewBottomH` — which is a
 * different model, and adopting it here would reverse a recorded decision from inside
 * the slice whose whole claim is that it builds nothing.
 */
export interface LayoutMode {
  /** Stable, and the id of the palette row that runs it. */
  id: string;
  /** The name it is found by, from the design brief. */
  label: string;
  surface: Surface;
  /**
   * What zone 4 does, or null on a surface that has none.
   *
   * Null is a decision rather than an omission. The Agents surface *is* the Thread, so
   * `inspectorVisible` never draws a column beside it; a mode writing `false` there would
   * discard a preference the user cannot see change and then hand them a closed inspector
   * on the next surface they walked onto.
   */
  inspector: boolean | null;
  /** What the row promises, read beside its name before it is pressed. */
  hint: string;
}

/**
 * The modes that exist, in the order the palette offers them before anything is typed.
 *
 * **Debug Bench arrived with the dock, which is what its absence was waiting for.** It is
 * Terminal with a log tab and a diagnostics dock; until spec 21.3 built the second half
 * the row could only have been `terminal` with the inspector closed, which is Terminal
 * First under a second name — a row promising a bench and delivering the terminal. Now it
 * names the Debug surface, where the log tab and the dock both are, and the inspector is
 * open because that is where a selected diagnostic's Thread is read.
 */
export const LAYOUT_MODES: LayoutMode[] = [
  {
    id: "terminal-first",
    get label() { return t("store.terminalFirst"); },
    surface: "terminal",
    inspector: false,
    // Also what a fresh profile starts in, which is not a reason to leave the row out:
    // it is the way back from the other two.
    get hint() { return t("store.terminalInspectorClosed"); },
  },
  {
    id: "mission-control",
    get label() { return t("store.missionControl"); },
    surface: "agents",
    inspector: null,
    get hint() { return t("store.agentsNoInspectorBesideIt"); },
  },
  {
    id: "review-desk",
    get label() { return t("store.reviewDesk"); },
    surface: "review",
    inspector: true,
    get hint() { return t("store.reviewInspectorOpen"); },
  },
  {
    id: "debug-bench",
    get label() { return t("store.debugBench"); },
    surface: "diagnostics",
    inspector: true,
    // The inspector is not decoration here: selecting a diagnostic moves zone 4's
    // subject to the Thread whose Block produced it, which is how spec 21.3 meets the
    // "selected Thread context" requirement without a sixth zone.
    get hint() { return t("store.diagnosticsInspectorOpen"); },
  },
];

/**
 * A progress claim currently standing on a pane.
 *
 * `clear` is excluded by the type: it is the program withdrawing its claim, and it
 * lands as the field's removal rather than as a state something could try to draw.
 */
export type PaneProgressShown = Exclude<api.PaneProgress, { state: "clear" }>;

/** A line of a file to go to. A new object each time, so asking for the same one goes there again. */
export interface OpenLine {
  path: string;
  line: number;
}

/** A pane in the terminal canvas. */
export interface Pane {
  id: string;
  /** What it shows where that is not a terminal (#1029). A pane without it has a shell or had one. */
  content?: PaneContent;
  /** The line its file was opened at. Never saved. */
  fileLine?: OpenLine;
  /**
   * What this pane was opened as — "Shell", or the host of an SSH session.
   *
   * Fixed at creation and saved with the session. It is the label, not the title: what
   * the program *currently* calls itself is `oscTitle`.
   */
  title: string;
  /**
   * The name the program in this pane gave itself, via OSC 0 or OSC 2.
   *
   * Absent until something in the pane sets one, and absent again when a program
   * clears it — which is not the same as a program naming itself the empty string, and
   * is why the tab falls back to its own name rather than going blank.
   *
   * Deliberately not in `SavedPane`, for the reason `bell` is not: it belongs to a
   * process that will not exist after a restart, and restoring it would have a fresh
   * shell wearing the name of a dead one until it happened to set its own.
   */
  oscTitle?: string;
  /**
   * A name somebody typed for this pane, which the well's header wears instead of
   * `pane 1`.
   *
   * The third name a pane can have, and the three do not overlap. {@link Pane.title} is
   * what the pane was *opened as* and is fixed at creation; {@link Pane.oscTitle} is what
   * the program in it currently calls itself and changes at every prompt; this is a
   * person's, and nothing but a person may write it. So it needs no `pinned` flag the way
   * a tab does — a tab has one because its two other sources want the same slot, and
   * `pane 1` is an ordinal that no program competes for.
   *
   * Absent until somebody types one, and absent again when they clear it, which is the
   * only way back to the ordinal.
   *
   * **In `SavedPane`, unlike `oscTitle`.** The reason `oscTitle` is not saved is that it
   * belongs to a process that will not exist after a restart; this belongs to the person,
   * who will. A name typed on a pane and gone after a quit is worse than no rename at all
   * — the same argument `titlePinned` is saved under.
   */
  name?: string;
  cwd: string;
  /** Set when this pane hosts an agent rather than a shell. */
  threadId: string | null;
  exited: boolean;
  exitCode: number | null;
  /**
   * Tervin has asked for a session in this pane and has not been answered yet.
   *
   * A fact about Tervin's own action, which is the only thing it can honestly
   * report here: there is no such thing as "reconnecting" to an SSH session, so
   * this is not a connection state. It is set when a spawn is sent and cleared
   * when that spawn answers, either way.
   *
   * Deliberately absent from `SavedPane`, for the reason `bell` is: it describes a
   * request made by a process that will not exist after a restart.
   */
  connecting?: boolean;
  /**
   * Why this window can no longer reach the supervisor holding this pane's session.
   *
   * The opposite claim from {@link Pane.exited} and it must never be collapsed into it.
   * An exit is a process that finished and a status Tervin watched it finish with; this
   * is a window that lost sight of a process which may still be running. A pane that
   * reported the first when the second happened would say "process exited" over a live
   * build and offer to run the command again, which is the one action that must not be
   * suggested about a session somebody may still be able to take back.
   *
   * Cleared by `markPaneRunning`, which is called from every route that gets a session
   * into a pane — a fresh shell, or the reattach the pane offers. Deliberately absent
   * from `SavedPane`, for the reason `connecting` is: it describes the reach of a
   * process that will not exist after a restart, and the next window asks for itself.
   */
  supervisorLost?: string;
  /**
   * Something in this pane rang the terminal bell while the pane was not focused.
   *
   * Attention, not history: it is set by `markPaneBell` and cleared the moment the
   * pane or its tab is selected, and it is deliberately absent from `SavedPane` —
   * a bell that rang before the last quit is not something to come back to.
   */
  bell: boolean;
  /**
   * The progress the program in this pane last stated, through OSC 9;4.
   *
   * The program's own claim, held only while it stands: set from `pane://progress`,
   * removed when the program clears it (st=0), on exit, and when this window loses
   * the supervisor holding the pane — a percentage that outlives its process is a
   * claim about nothing, and one that outlives Tervin's sight of the process is a
   * status where none was observed. Deliberately absent from `SavedPane`, for the
   * reason `bell` is: it describes a process that will not exist after a restart.
   */
  progress?: PaneProgressShown;
  /**
   * The status the program in this pane last reported about itself, through OSC 7501.
   *
   * The program's own claim and never Tervin's: it is drawn with "reported by the
   * program" and changes no Thread. Held only while it stands, and absent from
   * `SavedPane`, for the reasons `progress` is. See `applyProgramStatusChange`.
   */
  programStatus?: api.ProgramStatus;
  /** Tervin paused the idle agent in this pane (#1006). Not saved: it goes on before a restart. */
  agentPaused?: boolean;
  /** The one session the Codex in this pane has open, where the host could tell (#1006). */
  codexSession?: string;
  /**
   * A line an external tool put on this pane's header with `tervin ctl set-status`, under
   * that tool's name as the host recorded it. A claim like `programStatus`, so it changes
   * no Thread; absent from `SavedPane` because the tool that said it is not restored.
   */
  externalStatus?: { actor: string; text: string };
  /**
   * The program in this pane is reading input it does not echo — a password prompt.
   *
   * `sudo`, `ssh` asking for a passphrase, `read -s`, a bare `stty -echo`. Observed by
   * the host off the pty master's line discipline and delivered on `pane://secure-input`;
   * nothing in the window can work it out for itself, and for a daemon-supervised pane
   * the fd is not even in this process.
   *
   * It gates three things — this pane's screen is not serialised or saved, a broadcast
   * covering it sends nothing to anyone, and a paste into it is not kept in the paste
   * ring — and the pane wears a mark saying so for as long as it holds. Deliberately
   * absent from `SavedPane`: it describes a prompt inside a process that will not exist
   * after a restart, and a restored pane claiming one would gate a shell that is not
   * asking for anything.
   */
  secureInput?: boolean;
  /**
   * Program to run instead of the user's shell.
   *
   * Set for SSH, tmux, WSL, and Tier 3 agent panes: anything resolved through
   * `session-manager` rather than opened as a plain shell.
   */
  program?: string;
  args?: string[];
  env?: [string, string][];
  /** The set of variables its shell is started with, by id. The host reads the values (#984). */
  variableSet?: string;
  /**
   * The terminal profile this pane was opened from, when it was opened from one.
   *
   * Carried so a restored pane can say what it is rather than only what it runs, and
   * so Settings can find the panes a profile is responsible for. It is deliberately
   * *not* what the appearance below is read from: a profile edited after a pane opened
   * must not restyle a session that is already running, any more than editing it
   * restarts the shell.
   */
  profileId?: string;
  /**
   * The theme this pane is drawn with, overriding the workspace theme.
   *
   * Reaches the terminal grid and nothing else. The chrome around it — the tab strip,
   * the status rail, the panels — is drawn from CSS custom properties written on
   * `document.documentElement`, which is one global answer for the whole window and
   * cannot be per-pane without a second set of variables per pane. So a profile with a
   * light theme gives a light *terminal* inside the workspace's own chrome, and
   * Settings says exactly that rather than implying a light window.
   */
  themeId?: string;
  fontFamily?: string;
  fontSize?: number;
  /**
   * The pane id from a saved session that this pane replaces.
   *
   * Set only while restoring. Pane ids are generated per run, so saved output is keyed
   * by the old id and this is what maps it onto the pane that took its place.
   */
  restoreKey?: string;
  /**
   * Set on a pane brought back by Reopen (#563): the output its closed predecessor showed,
   * or null when none was kept, and when that one closed. Never saved.
   */
  reopened?: { output: string | null; closedAt: number };
  /**
   * The supervisor's own id for the session running in this pane, or absent when
   * none is.
   *
   * Written by `TerminalPane` when a spawn or an attach answers, cleared when the
   * session ends. It is here and not only on the pane's handle because it is part of
   * what a session snapshot has to record: `buildSnapshot` reads it, and a daemon
   * asked for a pane by any other name has never heard of it.
   *
   * It changes once per session rather than once per frame, which is what makes it
   * safe to keep in React at all — see the invariant in CLAUDE.md.
   */
  backendId?: string;
  /**
   * The supervisor id a restored pane may still be able to take over.
   *
   * Set only while restoring, exactly as {@link Pane.restoreKey} is, and read once by
   * `TerminalPane` before it decides between attaching and starting a shell. Separate
   * from `backendId` because the two are different claims: this one is a key from a
   * file, and `backendId` names a session this process has been told is running.
   */
  attachId?: string;
  /**
   * The agent session seen in the pane this one replaces, before Tervin restarted.
   *
   * Set only while restoring, as {@link Pane.restoreKey} is, and read by
   * `TerminalPane` on the path where no supervisor handed the pane back, to say which
   * session was not continued and what continues it (spec 055, US6). Cleared once that is
   * said and offered, or once a supervisor hands the pane back. Never saved: it is
   * about the pane before the restart, and this pane's own shell is not that session.
   */
  restoredAgent?: AgentSession;
  /**
   * The program this pane was opened with, which the restore that made it did not run (#434).
   *
   * Kept for the life of the pane, so the next restart holds it too. `offerHeld` is set only
   * while restoring: the command can start an agent, so it is offered at the prompt.
   */
  heldCommand?: HeldCommand;
  offerHeld?: boolean;
  /**
   * The folder an `ssh` in this pane was started in. `cwd` follows what the far side
   * reports, and starting `ssh` again there would let a relative `-F` config in that folder
   * decide which host it reaches (#531).
   */
  launchCwd?: string;
  /**
   * Where this pane's shell starts if `cwd` has gone by then: the project root, set only on a
   * pane that took its directory from the one it was opened beside (spec 051 T008). A Task's
   * tab or a committed layout's pane has none, because the project is not what it asked for.
   */
  fallbackCwd?: string;
  /** Set on a pane `tervin ctl split-pane` made; the host counts it for its caller by this. */
  splitToken?: string;
  /**
   * A command line stored with a launch configuration, waiting for a prompt to be
   * typed at.
   *
   * Set when {@link WorkspaceState.openLayout} creates the pane and cleared by
   * `TerminalPane` the moment it types it — which happens on the first OSC 133;B this
   * pane's shell sends, because before that there is no prompt for it to land on. It is
   * typed and never submitted: the newline is the user's.
   *
   * Deliberately absent from `SavedPane`'s producers here — `SnapshotSource` has no such
   * field — so a session snapshot never carries one. A pane that quit before its
   * command was typed comes back without it, which is the honest outcome: the launch
   * this belonged to is over.
   */
  pendingCommand?: string;
  /**
   * True when the pane reaches beyond this machine.
   *
   * The status rail shows it, and it changes what a destructive command means.
   */
  remote?: boolean;
  /**
   * The SSH profile Tervin launched this pane's `ssh` from: an alias in `~/.ssh/config`, or
   * the name somebody gave a saved connection or a terminal profile.
   *
   * Told to the host for a program's banner (#151), so it is taken at creation and never
   * from anything a program in the pane writes. Goes when {@link Pane.remote} does.
   */
  sshProfile?: string;
  /**
   * Why command boundaries are not being recorded in this pane, when something says
   * they are not. Absent means nothing has said so, which is not the same as a pane
   * that has been observed working.
   *
   * Two things write it and both are honest sentences of different kinds. `pty_spawn`
   * writes one at startup when the hook could not be injected into a shell Tervin
   * launched. `pane://integration` writes one at any point after that, when bytes have
   * come back from inside a command that took the prompt somewhere the hook does not
   * reach. Cleared by evidence — a `reporting` state or a Block that actually formed —
   * because a mark that arrived outranks every reason there was to expect none.
   *
   * Deliberately absent from `SavedPane`, for the reason `bell` is: it describes a
   * shell that will not exist after a restart.
   *
   * `TerminalPane` holds the same sentence outside React as well, because ⌘↑ and the
   * tab-close question read it on a keystroke path where a store subscription would
   * mean re-rendering a pane per press.
   */
  noBlocksReason?: string;
  /**
   * Why Blocks are forming in this pane and cannot be drawn where they happened.
   *
   * The sibling of `noBlocksReason` and deliberately not the same field, because the
   * two are different withdrawals and collapsing them would make one of them a lie.
   * A prompt that stopped sending its end mark still produces Blocks — they are
   * recorded, listed and searchable — and what goes is everything keyed to where on
   * screen the prompt ended: the cards the well draws, and the reading of the line
   * the user typed. Writing that into `noBlocksReason` would tell the Triggers
   * surface no Blocks exist and tell `paneObservability` a running command would
   * leave no trace, both of which would be false.
   *
   * Written only from `pane://integration`, on an observation about this pane's own
   * byte stream, and withdrawn by the one thing that refutes it — a prompt-end mark.
   *
   * Absent from `SavedPane` for the reason `noBlocksReason` is: it describes a shell
   * that will not exist after a restart.
   */
  unplacedBlocksReason?: string;
  /**
   * Set when this pane is one tmux pane of a control-mode attach.
   *
   * Its `id` is the backend id the attach minted, so writes and resizes go through
   * the ordinary `pty_*` commands and the backend routes them to tmux — the pane
   * needed no write path of its own. Deliberately absent from `SavedPane`: the
   * connection will not exist after a restart, and a restored copy would be a local
   * shell wearing a tmux pane's title. The session itself survives under tmux, and
   * Connections is where it is attached again.
   */
  tmuxCc?: {
    connectionId: string;
    /** The tmux session of a shell kept on a host (spec 057), which is what Reconnect names. */
    kept?: string;
    /** tmux's own name for it, set where its tab is kept in step with tmux (`tmuxtabs.ts`). */
    tmuxId?: string;
    /** The pane's size in tmux, and its window's, where that is not this window's to choose. */
    held?: { cols: number; rows: number; window: string };
    /** Another client shows it too, and is held to the size drawn here. */
    shared?: boolean;
  };
}

/**
 * A tab owns a pane tree.
 *
 * A tree rather than a list, because "arbitrary horizontal and vertical splits"
 * cannot be expressed as a list the moment someone splits one half of an existing
 * split — which is the second thing anyone does in a terminal.
 */
export interface Tab {
  id: string;
  /**
   * The tab's own name: what it is called when nothing in it says otherwise, and what
   * it is called permanently once `titlePinned` is set.
   */
  title: string;
  /**
   * Someone typed this tab's name, so no program may change it.
   *
   * Persisted, because a rename that survives until the next launch and then quietly
   * reverts is worse than no rename at all. Cleared by renaming to an empty name,
   * which is the only way back to following the panes.
   */
  titlePinned: boolean;
  /** Null only between creating a tab and opening its first pane. */
  root: PaneNode | null;
  activePaneId: string | null;
  /** Set when one pane is zoomed to fill the tab. */
  zoomedPaneId: string | null;
  /** The colour someone gave this tab to tell projects apart (#572). Saved with the session. */
  colour?: TabColour;
  /** The named group this tab is in (#572). Saved with the session. */
  group?: string;
  /** Set on every tab of a collapsed group, so the strip shows the group's name in their place. */
  groupCollapsed?: boolean;
  /** Kept at the front of the strip, and left by Close others (#975). Saved with the session. */
  pinned?: boolean;
  /** The space it is in (#930): absent until somebody makes one. */
  space?: string;
  /** Set on a floating or docked pane's tab, which the strip does not draw (#930; `spaces.ts`). */
  aside?: Aside;
  /** No macOS banner, sound or bounce from this tab (#1011). Saved with the session. */
  muted?: boolean;
  /**
   * Set when this tab is one tmux window of a control-mode attach, so a
   * `%window-renamed` can find it and a `%window-close` can end it.
   */
  tmuxCc?: { connectionId: string; window: string };
  /**
   * Set on a Task's tab (spec 051, US8): the worktree it was opened in, which is how the
   * control on the Board card and on the Agents row finds it again. The worktree rather
   * than the Task id because the Agents row is a Thread and holds the worktree Tervin
   * placed it in, not the Task. Not saved: after a relaunch it comes back as an ordinary
   * pinned tab in the same directory, which is true.
   */
  worktree?: string;
}

/**
 * The part of a program's own title that is worth putting on a tab.
 *
 * Every shell this product has met writes OSC 0 at each prompt, and what it writes is a
 * path: zsh's stock `%n@%m:%~` produces
 * `quintinbotes@Quintins-MacBook-Pro:~/Projects/tervin`, bash's `\u@\h:\w` the same
 * shape, and both of them are sixty characters of which the last eight are the only ones
 * that differ between two tabs. A strip of those truncates to `quintinbotes@Quintins…`
 * on every tab, which is a row of identical labels.
 *
 * So a title **that is a path** is shortened to its last segment and nothing else is
 * touched. That distinction is the whole of the rule: `vim`, `less` and every program
 * that names itself rather than its directory keep what they wrote, because the reason
 * this exists is that a path's identifying end is at the far end, and a name's is not.
 *
 * Shape rather than guesswork, which is why the tests are the shapes and not examples.
 * A `user@host:` prefix is dropped only when a path follows it; after that the remainder
 * has to *begin* `/` or `~/`, or be `/` or `~` entire. `~ is home` is therefore left
 * alone where `~/is/home` is not — a sentence that opens with a tilde is a sentence.
 *
 * Nothing is stored. This is a display decision and `Pane.oscTitle` still holds what the
 * program said, which is what the tab's tooltip goes on showing.
 */
export function shortTabTitle(title: string): string {
  // The prefix is dropped only as part of a match that also finds a path, so a title
  // that merely contains an `@` — `deploy@staging` — falls through to the return below.
  const path = title.replace(/^[^\s/:]+@[^\s/:]+:(?=[/~])/, "");
  if (path === "~" || path === "/") return path;
  if (!path.startsWith("~/") && !path.startsWith("/")) return title;
  // `filter(Boolean)` for a trailing slash, which `%~` does not write and a hand-set
  // title does. An empty result cannot reach here — the two roots returned above are
  // the only paths with no segment in them.
  const segments = path.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? title;
}

/**
 * What a tab is called on screen.
 *
 * Three sources, in the order they win. A pinned name is the user's and outranks
 * everything. Otherwise the tab wears the title of the pane it is focused on — following
 * focus rather than picking a winner, because in a split two shells retitle themselves
 * independently and a tab that showed whichever spoke last would flicker between them.
 * Failing both, the tab's own name, which is what a pane that has never named itself
 * leaves it with.
 *
 * The pane's title arrives through `shortTabTitle`, which takes the last segment of a
 * path and leaves everything else as the program wrote it. `tabFullTitle` below is the
 * unshortened form, for the tooltip.
 */
export function tabDisplayTitle(tab: Tab, panes: Record<string, Pane>): string {
  if (tab.titlePinned) return tab.title;
  return tabPaneTitles(tab, panes)
    .map((t) => t.short)
    .join(", ");
}

/**
 * The same title before it was shortened, which is what hovering a tab shows.
 *
 * A pinned name is returned unchanged by both functions, so a tooltip built from this
 * never claims there is more to a name than the tab is already showing.
 */
export function tabFullTitle(tab: Tab, panes: Record<string, Pane>): string {
  if (tab.titlePinned) return tab.title;
  return tabPaneTitles(tab, panes)
    .map((t) => t.full)
    .join(", ");
}

/**
 * What each pane in a tab is called, once per distinct name, in tree order.
 *
 * A pane is called what its program last titled it, else the directory it is in, else the
 * tab's own name: the design names a tab by its project (`shop-api`) and a split by both
 * (`shop-api, shop-web`), where a fixed "Shell" said nothing and a `·2` said only how many.
 * Joining every pane rather than following focus also keeps a split from flickering
 * between two shells that retitle themselves independently.
 */
function tabPaneTitles(
  tab: Tab,
  panes: Record<string, Pane>,
): { full: string; short: string }[] {
  const ids = tab.root ? listPanes(tab.root) : tab.activePaneId ? [tab.activePaneId] : [];
  const seen = new Set<string>();
  const out: { full: string; short: string }[] = [];
  for (const id of ids) {
    const pane = panes[id];
    // `.` is `makePane`'s placeholder for "no directory known yet", not a name.
    const dir = pane?.cwd && pane.cwd !== "." ? pane.cwd : null;
    const full = fileOf(pane?.content) ?? (pane?.content ? pane.title : pane?.oscTitle) ?? dir ?? tab.title;
    const short = pane?.content ? pane.title : shortTabTitle(full);
    if (seen.has(short)) continue;
    seen.add(short);
    out.push({ full, short });
  }
  return out.length > 0 ? out : [{ full: tab.title, short: tab.title }];
}

/**
 * The panes one keystroke goes to while broadcast is on.
 *
 * The membership is fixed at the moment it is switched on and never grows by itself. A
 * pane that closes leaves the set; a pane opened afterwards does **not** join it, because a
 * pane joining a broadcast nobody re-confirmed is exactly the surprise this mode has to
 * avoid — you split a shell to watch a log and it starts receiving what you type at a
 * production prompt. It grows only by a palette row that names what it adds: the pane in focus
 * (spec 051, US9), or a pane or a tab's panes elsewhere (#1007, `lib/broadcasttabs.ts`).
 *
 * Switching it on leaves out a pane bound to a Thread and a pane on the alternate screen:
 * a broadcast `y` and Return answers an agent's own prompt in every member showing one,
 * and a full-screen program reads keys as commands. A member that starts an agent
 * afterwards stays a member (Q5's default).
 *
 * Switching it on takes one tab's panes, which are on screen together, so each of them can
 * carry its own mark. There is no gate underneath this: Tervin Rules classify commands a
 * *shell* reports, not keystrokes. So a member that is out of sight has to be said by what is
 * in sight, and two things say it. Each mark carries the *count*, of panes and of tabs, rather
 * than being an on/off dot, which also covers a zoomed pane's hidden siblings. And each tab
 * that holds a member says so in the strip, or in the sidebar while the strip is hidden.
 *
 * Not persisted, and not in `SavedPane`'s neighbourhood for the reason `bell` is not: it
 * describes shells that will not exist after a restart, and a mode that writes to several
 * of them at once must never be found already on.
 */
export interface Broadcast {
  tabId: string;
  /** Every member, including the pane focus happens to be in. */
  paneIds: string[];
  /** The tab a member was added in, by pane id; `tabId` for one that is not here (#1007). */
  others?: Record<string, string>;
  /**
   * The second sentence switching it on said, about the panes it left out or the one a
   * row added since, kept so it is taken back with {@link BROADCAST_NOTICE} by text.
   */
  leftOut?: string;
}

/**
 * What the mark in each member pane says.
 *
 * The count is what is actually reachable, never the size of the set. A member whose
 * shell has exited receives nothing, and a strip reading "3 panes" over two live shells
 * would be claiming a delivery that did not happen — which is the whole failure this
 * indicator exists to prevent, in miniature.
 *
 * Three ways to be unreachable and they are told apart, because the answer to each is
 * different: an exited shell is over and the pane is one short for good; a pane whose
 * session has not started yet will join within a frame or two of opening; and a pane
 * whose supervisor this window has lost may still have a shell in it, somewhere nothing
 * here can write to. The third is counted rather than folded into the first, because
 * "the shell exited" is a claim about a process and losing a supervisor is not.
 *
 * The digits are unseparated: these are counts of panes on one screen, never large
 * enough for a thousands separator to be doing anything but adding a character.
 */
export function describeBroadcast(
  total: number,
  exited: number,
  starting: number,
  lost = 0,
  tabs = 1,
): string {
  const reachable = total - exited - starting - lost;
  if (reachable === total) return t(tabs > 1 ? "store.broadcastToTabs" : "store.broadcastToPanes", { total, tabs });

  const why: string[] = [];
  if (exited > 0) {
    why.push(exited === 1 ? t("store.oneShellHasExited") : t("store.shellsHaveExited", { exited }));
  }
  if (starting > 0) {
    why.push(starting === 1 ? t("store.oneHasNoSessionYet") : t("store.haveNoSessionYet", { starting }));
  }
  if (lost > 0) {
    why.push(lost === 1 ? t("store.oneHasLostItsSupervisor") : t("store.haveLostTheirSupervisor", { lost }));
  }
  return t(tabs > 1 ? "store.broadcastToSomeInTabs" : "store.broadcastToSome", { reachable, total, tabs, why: why.join(", ") });
}

/** False while a change made in another window is taken over, which that window has recorded. */
let recording = true;

function takeOver(records: boolean, work: () => void): void {
  recording = records;
  try {
    work();
  } finally {
    recording = true;
  }
}

/** Saves of the session on their way, and the last delete of it. See {@link deleteSession}. */
const sessionSaves = new Set<Promise<unknown>>();
let sessionDelete: Promise<unknown> | null = null;

/**
 * Delete the session after every save and delete already asked for has finished; a save asked
 * for meanwhile waits for it, in {@link saveAfterDelete}.
 *
 * They undo each other's rows: a delete that lands late takes a fresh save with it, and a save
 * that lands late leaves output behind a delete that was said to have removed it all (#437).
 */
function deleteSession(write: () => Promise<void>): Promise<void> {
  const asked = Promise.all([...sessionSaves, sessionDelete]).then(write);
  const settled = asked
    .catch(() => {})
    .finally(() => {
      if (sessionDelete === settled) sessionDelete = null;
    });
  sessionDelete = settled;
  return asked;
}

/**
 * Save the session, at once unless a delete of it is on its way. Never behind another save: the
 * last is sent as the window goes, and what is still queued then is lost.
 */
function saveAfterDelete(write: () => Promise<void>): Promise<void> {
  const asked = sessionDelete ? sessionDelete.then(write) : write();
  const settled: Promise<void> = asked.catch(() => {}).finally(() => sessionSaves.delete(settled));
  sessionSaves.add(settled);
  return asked;
}

/**
 * Delete the saved layout and every pane's saved output. Rejects if either was refused.
 *
 * Every window's layout, not only this one's (#330): the switch is one setting, and a later
 * window's session left behind would reopen that window at the next launch.
 */
async function deleteSavedSession(): Promise<void> {
  const others = api
    .workspaceList()
    .then((rows) =>
      Promise.all(
        rows
          .filter(([id]) => isWindowSessionId(id) || id === sessionIdFor("main"))
          .filter(([id]) => id !== sessionIdFor(api.windowLabel()))
          .map(([id]) => api.workspaceDelete(id)),
      ),
    );
  const answers = await Promise.allSettled([
    api.workspaceSave(sessionIdFor(api.windowLabel()), "Last session", ""),
    api.scrollbackRetain([]),
    others,
  ]);
  const refused = answers.find((answer) => answer.status === "rejected");
  if (refused) throw refused.reason;
  useWorkspace.setState({ sessionUnread: false });
}

/** Waits before each later read of the saved session: a database another write holds is soon free. */
const READ_SESSION_AGAIN_MS = [250, 1000];

async function readSavedSession(): Promise<string | null> {
  for (const wait of READ_SESSION_AGAIN_MS) {
    try {
      return await api.workspaceLoad(sessionIdFor(api.windowLabel()));
    } catch {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return api.workspaceLoad(sessionIdFor(api.windowLabel()));
}

/**
 * What is said on the rail the moment broadcast is switched on.
 *
 * One fixed sentence rather than a formatted one, so {@link WorkspaceState.clearNotice}
 * can take it back by text when the mode ends. The count belongs in the pane marks, which
 * is where it stays true as panes close.
 *
 * It says the three things a user cannot see: that the keystrokes leave the pane they
 * were typed in, that nothing gates them on the way — Tervin Rules classify commands a
 * shell reports, and a keystroke is not a command yet — and that a paste answered once by
 * the focused pane's own confirmation is then sent to every member.
 */
export const BROADCAST_NOTICE =
  () => t("store.broadcastIsOnWhatYou");

/**
 * What the rail says while a broadcast is holding for a password prompt.
 *
 * The one thing broadcast *does* gate, and it has to be said out loud: keystrokes stop
 * arriving in the other panes and nothing else on screen would explain why. A broadcast
 * that quietly delivered to some panes and not others would be worse than either — the
 * password would land in exactly the panes that are echoing and capturing it — so the
 * fan-out stops entirely and this sentence is why.
 *
 * A fixed sentence, like {@link BROADCAST_NOTICE}, so `clearNotice` can take it back by
 * text the moment the prompt is answered. Which pane is holding it is on that pane's own
 * mark, where it stays true as panes come and go.
 */
export const BROADCAST_SECURE_INPUT_NOTICE =
  () => t("store.broadcastIsHoldingAPane");

/**
 * What switching broadcast on says about the panes it left out, or null when it left none.
 *
 * Each pane is named, under why: an agent's pane and a full-screen program's are left out
 * for different reasons, and the person deciding whether to add one back needs to know
 * which it is. A pane that is both is counted once, as an agent's. A literal at its call
 * site, as {@link BROADCAST_NOTICE} is.
 */
function leftOutSentence(
  panes: Pane[],
  agents: string[],
  fullScreen: string[],
  files: string[],
  talks: string[],
  pages: string[],
  unseen: string[] = [],
): string | null {
  const named = (ids: string[]) =>
    ids
      .map((id) => panes.find((p) => p.id === id))
      .map((p) => `“${p?.name ?? p?.oscTitle ?? p?.title ?? t("store.aShell")}”`)
      .join(", ");
  const parts: string[] = [];
  if (agents.length > 0) {
    parts.push(
      agents.length === 1
        ? t("store.n1PaneRunningAnAgent", { agents: named(agents) })
        : t("store.panesRunningAnAgentWere", { n: agents.length, agents: named(agents) }),
    );
  }
  if (fullScreen.length > 0) {
    parts.push(
      fullScreen.length === 1
        ? t("store.n1PaneOnTheAlternate", { fullScreen: named(fullScreen) })
        : t("store.panesOnTheAlternateScreen", { n: fullScreen.length, fullScreen: named(fullScreen) }),
    );
  }
  if (unseen.length > 0) parts.push(t("broadcast.leftOut.unseen", { n: unseen.length, names: named(unseen) }));
  if (files.length > 0) parts.push(t("broadcast.leftOut.files", { n: files.length, names: named(files) }));
  if (talks.length > 0) parts.push(t("broadcast.leftOut.talks", { n: talks.length, names: named(talks) }));
  if (pages.length > 0) parts.push(t("broadcast.leftOut.pages", { n: pages.length, names: named(pages) }));
  return parts.length > 0 ? parts.join(" ") : null;
}

/**
 * Take back what switching broadcast on said, once `before`, the broadcast that said it,
 * has ended. Every route that can end one calls this after its `set`.
 */
export function withdrawBroadcastNotices(
  state: { broadcast: Broadcast | null; clearNotice: (message: string) => void },
  before: Broadcast | null,
): void {
  if (state.broadcast) return;
  state.clearNotice(BROADCAST_NOTICE());
  if (before?.leftOut) state.clearNotice(before.leftOut);
}

/** The tab a member has to be in to stay one. */
export const broadcastTabOf = (broadcast: Broadcast, paneId: string): string =>
  broadcast.others?.[paneId] ?? broadcast.tabId;

/**
 * The broadcast that survives a change to the pane tree.
 *
 * Only shrinks, never grows by itself: this is what a pane closing does to the set, and
 * the panes it names are filtered against the tree rather than the pane records, so a
 * pane detached into a tab of its own leaves too. An explicit `addToBroadcast` is the one
 * way in after it is switched on.
 *
 * Null when one member is left, because a broadcast to one pane is ordinary typing with a
 * mark over it, and a mark that means nothing is worse than no mark.
 */
export function survivingBroadcast(broadcast: Broadcast | null, tabs: Tab[]): Broadcast | null {
  if (!broadcast) return null;
  const live = new Map(tabs.map((tab) => [tab.id, tab.root ? listPanes(tab.root) : []]));
  const paneIds = broadcast.paneIds.filter((id) => live.get(broadcastTabOf(broadcast, id))?.includes(id));
  if (paneIds.length === broadcast.paneIds.length) return broadcast;
  return paneIds.length > 1 ? { ...broadcast, paneIds } : null;
}

/**
 * A command Tervin has seen start and has not seen end.
 *
 * Live state, never persisted and never read back from the database. A Block is only
 * written on completion — deliberately, because a row saying "running" that outlives
 * the process that was running is a lie the next launch cannot detect — so this is the
 * only place a running command exists, and it exists for exactly as long as Tervin can
 * still observe the pane it is in.
 */
export interface RunningBlock {
  /** The Block id, which is what `block://finished` names. */
  blockId: string;
  /** The *store's* pane id, resolved by the pane that saw the event. */
  paneId: string;
  command: string;
  /** `Date.now()` when the start arrived, for elapsed time. */
  startedAt: number;
}

/**
 * A command that finished somewhere the user was not looking.
 *
 * Also live state. It exists between the finish arriving and the pane being shown, which
 * is the window in which nothing else in the workspace would say the command is over.
 */
export interface FinishedBlock {
  blockId: string;
  /** The *store's* pane id, carried over from the running entry this replaced. */
  paneId: string;
  command: string;
  /**
   * What the Block engine concluded, passed straight through.
   *
   * Not re-derived from an exit code here: the tab's marker and the Block's own row have
   * to agree, and two places deciding what "failed" means is how they stop agreeing.
   */
  status: api.BlockStatus;
}

/**
 * What one Block's output parsed into, read back for the diagnostics dock.
 *
 * Everything here was produced by `block-engine`'s parser when the command finished and
 * is copied across unchanged. Nothing in this shape is derived a second time: a dock that
 * re-decided what counted as an error would be a second opinion about a Block the row
 * itself already carries an answer for.
 */
export interface BlockDiagnostics {
  blockId: string;
  /** The command that produced them, so a row can say where it came from. */
  command: string;
  /** The Thread that ran it, or `null` for a command typed in a pane. */
  threadId: string | null;
  /** The parser's diagnostics, in the order it emitted them. */
  diagnostics: api.ParsedDiagnostic[];
  /**
   * The paths this Block's output named that the parser found on disk.
   *
   * A set rather than the whole `parsed.paths` list, because the only question the dock
   * asks of it is whether a diagnostic's path has somewhere to go. Absence means *not
   * observed*, never "not there": the parser stops stat'ing after 200 checks per Block
   * and records the rest as `false`, so a route offered on anything but a positive
   * observation would be Tervin claiming to know a file exists.
   */
  onDisk: string[];
  /** Ports named in the output, as `BlockSummary` already reports them. */
  ports: number[];
}

/**
 * How many Blocks the diagnostics dock reads the bodies of.
 *
 * Each one is an IPC round trip that answers with a whole Block — its inline output
 * included — and the list it walks is `blocksQuery`'s, which returns up to 300 rows. So
 * the bound is on what a person can read rather than on what the query happened to
 * return: twelve failing commands is more than an edit-build-test loop revisits, and it
 * is already three screens of a dock 172px tall. Past it the dock says how many Blocks
 * it read, so the cut is on screen rather than silent.
 */
export const MAX_DIAGNOSTIC_BLOCKS = 12;

/**
 * A program's OSC 52 clipboard write, waiting on an answer.
 *
 * Held as its own list rather than as a notice, because a notice is a sentence and this
 * is a question: it needs two buttons and a way to remember the answer. The bytes are
 * already here, so answering it needs no round trip to the backend — the write is
 * `navigator.clipboard.writeText`, performed only once someone has said yes.
 */
export interface ClipboardRequest {
  /** This request, so an answer names one row rather than an index that has moved. */
  id: string;
  /** The *store's* pane id, resolved by the pane that saw the event. */
  paneId: string;
  /** Whatever OSC 7 last said about that pane's shell, or `local`. */
  host: string;
  /** The OSC 52 selection target: `c` for the clipboard, `p` for the X primary. */
  selection: string;
  text: string;
  /** Length in bytes, which stops being `text.length` as soon as the payload is not ASCII. */
  bytes: number;
}

/** A program that asks to read the clipboard, or one whose host is not allowed to ask (#1025). */
export interface ClipboardRead {
  id: string;
  /** The *store's* pane id. */
  paneId: string;
  host: string;
  /** The host's number for the question. */
  question: number;
  /** The size, or null where the row offers to let its host ask. */
  bytes: number | null;
}

/**
 * Pending clipboard questions kept at once.
 *
 * A program in a loop can emit OSC 52 as fast as it can write, and an unbounded list
 * would push the whole workspace off the bottom of the window. The oldest goes when the
 * cap is reached, which is the safe direction: a request that was never answered wrote
 * nothing, so dropping it denies it. Eight because the rail is a few rows before it
 * stops being a rail, and nobody answers a ninth question about the same program.
 */
const MAX_CLIPBOARD_REQUESTS = 8;

/** Settings key holding the hosts whose clipboard writes were answered "always". */
const CLIPBOARD_HOSTS_KEY = "clipboardAllowedHosts";

/** Settings key holding the hosts whose programs may ask to read it. `clipboard_read.rs` reads it. */
const CLIPBOARD_READ_HOSTS_KEY = "clipboardReadHosts";

/**
 * Settings key holding palettes the user authored or imported, as a JSON array.
 *
 * Kept out of the `appearance` record on purpose. That record is a small set of
 * scalars rewritten whole on every font-size nudge; a list of full colour tables
 * rewritten with it would make a slider drag rewrite every palette the user owns.
 *
 * Still spelled `customThemes` after spec 20.4 split the type. The row is a user's data
 * and the split is not a reason to make them lose it — `registerCustomPalettes` brings a
 * stored fused theme forward and says what it dropped.
 */
export const CUSTOM_THEMES_KEY = "customThemes";

/**
 * How to name a host in a sentence.
 *
 * The builder writes `local` when OSC 7 never said otherwise, and "always allow from
 * local" reads like the name of a machine somebody has. The rest are real hostnames and
 * are said as they arrived. Empty is a pane Tervin cannot place, which is no machine's name.
 */
export function describeHost(host: string): string {
  if (host === "") return t("host.unknown");
  return host === "local" ? t("store.thisMachine") : host;
}

/**
 * A tab close waiting on an answer, and the evidence that made it worth asking.
 *
 * A snapshot rather than a live view. The question was raised for a reason, and a
 * reason that rewrites itself while the dialog is up — a command finishing a second
 * after the question appeared — would leave the user answering something they were
 * never asked.
 *
 * The two lists are different kinds of statement and are shown as such. `running` is
 * something Tervin saw: a command started in this tab and no end for it. `unobserved`
 * is the absence of a way to see at all, which is not the same as seeing nothing.
 */
export interface PendingClose {
  /**
   * Which unit the question is about, and it decides what confirming destroys.
   *
   * This was a tab-only question, and ⌘W closed a pane with a running command without
   * asking anything at all. The asymmetry ran the wrong way: ⌘⇧W takes a whole tab and
   * confirmed, while ⌘W takes one pane, is the far more frequent press, and did not.
   * A build killed silently by the smaller gesture is the worse of the two.
   */
  scope: "tab" | "pane";
  tabId: string;
  /** Every tab one question is about, `tabId` the first, where it is about several (#975). */
  tabIds?: string[];
  /** The pane the question is about when `scope` is `pane`, and null when it is a tab. */
  paneId: string | null;
  /** The tab's or pane's title as it read when the question was asked. */
  title: string;
  /** Commands seen start here and not seen end, oldest first. */
  running: string[];
  /** Once per distinct reason a pane here cannot be observed, in that pane's own words. */
  unobserved: string[];
  /**
   * Set when the question is "Replace this tab" (spec 051, US7 AS4): the layout that opens
   * once the tab has gone, and every shell in the tab by name, since all of them end.
   */
  replaceWith?: { config: LaunchConfiguration; shells: string[] };
  /**
   * The panes the question was about. A program can add one while it stands, and a yes to closing
   * these is not a yes to closing that, so the question is then asked again.
   */
  panes?: string[];
  /** What the close was a step of (undoing a split), run once it is confirmed and done. */
  after?: () => void;
}

/**
 * What the completion menu was opened about.
 *
 * A snapshot, for the same reason `PendingClose` is one: the answer is inserted into a
 * command line, and a line that changed between the question and the answer would
 * take a suffix computed against text that is no longer there.
 *
 * `line` is nullable because Tervin genuinely may not know what is typed. `null` is
 * a pane whose shell has never sent OSC 133;B — one opened on `ssh`, or on a shell
 * whose hook was declined — or a cursor that has left the prompt's row. `""` is a
 * prompt with nothing on it, which is a different fact and gets a different
 * sentence.
 */
export interface CompletionSubject {
  /** The UI's pane id, which is what `currentLine` and `writeToPane` are keyed on. */
  paneId: string;
  /** What was on the prompt's row when the chord was pressed, or null. */
  line: string | null;
  /** The pane's directory. Half the question: `git checkout ` answers about a repository. */
  cwd: string | null;
  /** The shell's answer, where Tab opened the menu and had it already (#993). */
  answer?: api.ShellCompletions;
  /**
   * The set-up shell inside the pane's own, which is asked instead (#1033): the host's id for the
   * pane, and the command that led there. It says itself what its line is, so `line` is null.
   */
  far?: { backendId: string; command: string };
}

/** Typography and terminal behaviour, persisted to the workspace database. */
export interface Appearance {
  /** Use the person's Ghostty config where they set nothing here (#968); see `lib/ghostty`. */
  ghosttyConfig: boolean;
  /**
   * The terminal palette: the sixteen ANSI colours, the foreground and the cursor.
   *
   * Still called `themeId` because it is a persisted row and the ids in it are the ones
   * it always held — the field names a `TerminalPalette` now, and no stored workspace
   * has to be migrated for that to be true. Nothing here decides the window's light or
   * dark; that is `theme`, and the two never move together.
   */
  themeId: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  /** How heavy the terminal's ordinary text and its bold text are drawn, as CSS weights. */
  fontWeight: number;
  fontWeightBold: number;
  /** Whole screen pixels added between terminal characters, xterm's own unit. */
  letterSpacing: number;
  /** The least contrast terminal text has with what is behind it, 1 to 21. 1 changes nothing. */
  minimumContrast: number;
  /** Draw the picture in Tervin's folder behind the terminal (#995); see `lib/terminalimage`. */
  terminalImage: boolean;
  /** How strongly, in percent. What is drawn is held to the limit computed from the picture. */
  terminalImageStrength: number;
  /** Pixels between a pane's edge and its text, at the sides and above and below; `lib/terminallook`. */
  terminalPaddingX: number;
  terminalPaddingY: number;
  /** Whether a full-screen program keeps that space. Off gives it the whole pane. */
  fullScreenPadding: boolean;
  /** Finished commands drawn closer together. */
  compactCommands: boolean;
  /** The whole window's size, 1 being its own. The terminal font's size is `fontSize`. */
  interfaceZoom: number;
  ligatures: boolean;
  /** Ligatures drawn in the terminal grid itself (#564); see `lib/ligatures`. Off by default. */
  gridLigatures: boolean;
  /**
   * Draw the rest of a command this project has run, dim after the cursor, and type it on
   * the accept key (#567). Off by default: a suggestion is a guess, and a terminal that
   * starts guessing at every keystroke is one the person did not ask for.
   */
  inlineSuggestions: boolean;
  /**
   * Colour the command at the prompt as it is typed, and underline a program that does not
   * exist (#971). Off by default: the prompt is the shell's own until the person asks.
   */
  commandColours: boolean;
  /**
   * Cover keys, tokens and passwords where they are drawn (#981); see `lib/cover`. Off by
   * default: it changes nothing a program printed and nothing that is recorded.
   */
  hideSecrets: boolean;
  /**
   * Offer dictation (#1037); see `lib/dictation`. Off by default, and `settings.toml` cannot turn it
   * on: it is what lets a press open the microphone.
   */
  dictation: boolean;
  /** The language it listens for, as `nl-NL`; empty is the Mac's own. */
  dictationLanguage: string;
  /** The person's own patterns, each a regular expression, beside the shapes Tervin knows. */
  hideSecretPatterns: string[];
  /**
   * Where no recorded command extends the line, suggest what the shell itself completes it
   * with (#972); see `lib/shellsuggest`. A switch of its own, and off: it starts a shell at a
   * pause in typing, and a completion script can run programs in the pane's folder.
   */
  shellSuggestions: boolean;
  /**
   * When the shell's completions are drawn (#993): on ⌘E and nothing else, on Tab as well
   * (`terminal/heldtab`), or as well at a pause in typing (`terminal/typedmenu`). ⌘E alone by
   * default: Tab is the shell's, and asking at a pause runs completion scripts nobody asked for.
   */
  completions: "key" | "tab" | "typing";
  /** The key that types a suggestion. See `lib/suggest`. */
  suggestionAcceptKey: SuggestionAcceptKey;
  /** Panes opened from now on measure emoji by grapheme cluster (#338); see `lib/graphemes`. Off by default. */
  graphemes: boolean;
  cursorStyle: "block" | "underline" | "bar";
  cursorBlink: boolean;
  copyOnSelect: boolean;
  /** The pane the pointer moves into takes the keyboard. See `lib/focusfollows`. */
  focusFollowsMouse: boolean;
  /** tmux's default keys behind Ctrl-b, in a pane. Off by default; see `lib/tmuxkeys`. */
  tmuxKeys: boolean;
  /**
   * The button that pastes in a pane, asking about several lines as ⌘V does. Off by default,
   * and never while the program in the pane has the mouse.
   */
  pasteOnClick: "off" | "middle" | "right";
  /**
   * Show a program's bell: a pulse on the pane border, and a marker on the tab when
   * the pane that rang was not the focused one.
   *
   * On by default. A bell is a program asking for attention — `read` waiting on input,
   * a build finishing, a completion with nothing to complete — and a terminal that
   * discards it silently is losing a message the program deliberately sent.
   */
  visualBell: boolean;
  /**
   * Play a short tone on the bell.
   *
   * Off by default, and that is not timidity: a shell rings on every ambiguous
   * completion, so an audible bell on by default would make ordinary typing beep.
   * Someone who wants it knows they want it.
   */
  audibleBell: boolean;
  /**
   * What happens when a program asks to write the system clipboard through OSC 52.
   *
   * `ask` by default, and there is deliberately no third value. An `allow` here would
   * hand the clipboard to anything running in any pane — including a process on a
   * remote host, which is the case OSC 52 exists for and the one the refusal was
   * written for. An "always allow" answered about a named machine is a decision
   * somebody made about that machine; a global default is not, so it is not offered.
   */
  clipboardWrites: "ask" | "deny";
  /** Blocks are shown as structured units, or the pane runs continuous. */
  blocksEnabled: boolean;
  /** Lines of live scrollback held per pane. */
  scrollback: number;
  /**
   * Typing at the prompt jumps the viewport back to the live end.
   *
   * On by default, and it is xterm's own `scrollOnUserInput` rather than a mechanism of
   * Tervin's — the setting exposes a behaviour that was always there, it does not add
   * one. Off is for reading scrollback with a shell that echoes: every keystroke would
   * otherwise take the screen away from what is being read.
   *
   * It says nothing about output. Output never moves a viewport that has been scrolled
   * up, whatever this is set to, because xterm advances the view only when the view is
   * already at the bottom. There is no separate scroll-lock for that reason.
   */
  scrollOnInput: boolean;
  /**
   * Draw typed letters before a machine reached by `ssh` answers, where it answers slowly (#1009);
   * see `terminal/guesses`. On: it draws nothing on a fast link, or before an echo was seen.
   */
  guessTyping: boolean;
  /**
   * Write commands in a text field at the pane's foot instead of on the shell's own line (#1032);
   * see `terminal/commandfield`. Off: the shell's keys and widgets do not work in it.
   */
  commandField: boolean;
  /**
   * Keep a list of what was copied or pasted through Tervin, for the ⇧⌘H picker.
   *
   * On by default, and the disclosure rather than the switch is what makes that
   * defensible: the list is in memory only, capped, and gone when the app quits, and the
   * Settings row says all three. It is not the system pasteboard's history — Tervin
   * cannot read that and does not poll for it — so nothing copied in another application
   * is here.
   *
   * Switching it off empties it on the spot in `setAppearance` rather than at the next
   * launch. The list routinely holds a password, and a control labelled "keep" that left
   * the kept copy in memory would not be doing what its label says at the moment it is
   * used.
   */
  pasteHistory: boolean;
  /**
   * Characters that end a word for double-click selection.
   *
   * Excludes `/`, `.`, `-` and `_` so a path or a flag selects as one token,
   * which is what a terminal user almost always wants.
   */
  wordSeparators: string;
  /** Announce output to assistive technology. */
  screenReaderMode: boolean;
  /**
   * Which Option keys send Meta (`ESC` and the key) rather than the character the layout
   * puts there. `both` by default, which is what every pane did before this was a setting.
   */
  optionAsMeta: OptionAsMeta;
  /**
   * Editing bindings for the prompt composer.
   *
   * `native` by default. A terminal user has muscle memory, but guessing which is a
   * worse failure than not guessing — someone who has not asked for vim would find
   * their text box eating keystrokes.
   */
  composerMode: "native" | "emacs" | "vim";
  /** Vim keys in the file panel's editor. Off, so that a box of text types. */
  editorVim: boolean;
  /** Save the file panel's edit after a pause. Off: a save is a press. */
  fileAutosave: boolean;
  /** Have a running language server format the file panel's text before a save. */
  formatOnSave: boolean;
  /**
   * Where the tab strip lives.
   *
   * A preference rather than a decision, because it is genuinely contested: people who
   * came from iTerm expect the top, people who came from a tiling window manager often
   * want the side, and a vertical strip is the only one that stays readable with twenty
   * tabs open.
   */
  tabBarPosition: "top" | "bottom" | "left" | "right";
  /** Do not draw the strip (#1007). `shell/HiddenTabs.tsx` says what it said. */
  tabStripHidden: boolean;
  /** The interface's language: the Mac's, English, or one `lib/language` has a file for (#1039). */
  language: LanguageChoice;
  /** Which end of a tab its close button is at (#1007). */
  tabCloseSide: "left" | "right";
  /** What ⌃Tab goes through: the tabs in the order they were last used, or as they stand (#975). */
  tabCycle: "recent" | "position";
  /** What a tab in a strip at the side says under its name, each on its own switch (#974). */
  sideTabFolder: boolean;
  sideTabBranch: boolean;
  sideTabChanges: boolean;
  sideTabAgent: boolean;
  /** Whether the file explorer column is shown. */
  explorerVisible: boolean;
  explorerSide: "left" | "right";
  /** Show dot-files in the explorer. */
  explorerShowHidden: boolean;
  /**
   * Show gitignored entries in the explorer.
   *
   * Off by default for the same reason the listing withholds them: a tree that opens
   * on `target/` and `node_modules/` buries the files the person came to find under
   * the ones git already agreed to forget.
   */
  explorerShowIgnored: boolean;
  /**
   * Where a new terminal opens, for the tab strip's `+` and ⌘N (`terminal.new`).
   *
   * It used to add a pane, which split the view and made the tab look renamed. Now it
   * makes a tab by default — but someone who mostly splits should be able to say so
   * rather than reaching for a different control every time.
   */
  newButtonAction: "tab" | "pane" | "window";
  /**
   * What ⌘T opens (#982): `terminal`, `worktree`, or the id of a saved layout. New terminal and the
   * `+` button do not read it, so there is always a key that gives a plain terminal.
   */
  newTabOpens: string;
  /** Where a new window, tab and pane start: see `lib/startfolder`. */
  newWindowFolder: string;
  newTabFolder: string;
  newPaneFolder: string;
  /**
   * Name the bindings in force along the bottom of the window, above the status rail.
   *
   * Off by default, and that is not timidity either: it is a second permanent row of
   * chrome on a product whose point is the terminal underneath it, and someone who has
   * learned the six chords they use should not pay 26px for a list of them forever.
   *
   * The bar's own Hide control writes this rather than a per-session flag, so dismissing
   * it is the same decision as never having asked for it — a bar that came back next
   * launch would make Hide a control that does nothing lasting.
   */
  keyHints: boolean;
  /**
   * Reopen the last session's tabs, panes, directories and recent output.
   *
   * On by default. Losing the arrangement you built — four panes, each in the right
   * directory, one on a remote host — is the cost that keeps people running tmux under a
   * terminal that cannot do this.
   *
   * The processes are not revived, unless they went on in the background
   * (`keepTerminals`), and each restored pane says which of the two happened to it, above its new prompt. Recent output is kept in the same local
   * database as Blocks, ages out on the history retention window (which never prunes a
   * Block), and is cleared the moment this is switched off.
   */
  restoreSession: boolean;
  /** Whether a launch starts the process that keeps terminals running (`kept.rs`, #992). */
  keepTerminals: boolean;
  /** The prefix key of `tervin attach`, as `ctrl+a`. Empty is tmux.conf's, then Ctrl-b (`attach/keys.rs`, #1031). */
  attachPrefix: string;
  /** Minutes until an agent nobody uses is paused (`agent_pause.rs`, #1006). 0 is never. */
  pauseAgentsAfter: number;
  /**
   * How far a pane without the keyboard fades toward the terminal background, as a
   * fraction from 0 to `MAX_INACTIVE_PANE_DIM`.
   *
   * Off by default, and that is not timidity: a terminal that fades three of its four
   * panes the first time it is opened looks broken to somebody who never asked for it.
   * Four panes is a state a user builds deliberately, and this is a preference they
   * reach for once they are in it.
   */
  inactivePaneDim: number;
  /**
   * The window's theme: the operating system's, or one of the two the design draws.
   *
   * Spec 048 replaced the three chromes with this. A record written before it holds
   * `chromeId` and `themeSync` instead, which `themeFromStored` reads once and nothing
   * writes back.
   */
  theme: Theme;
  /**
   * The terminal on the theme's own terminal tokens, or on the dark ones whatever the
   * window is. "Always dark" is for somebody whose prompt was written for a dark
   * background and who still wants a light window around it.
   */
  terminalColours: "follow" | "dark";
  /**
   * The readouts the design hides until asked for, each with its own switch.
   *
   * They replace Quiet chrome, which hid all of them at once. Nothing that waits on the
   * person, no fault and no control is one of them: those are always drawn, which is why
   * these can be off by default.
   */
  readouts: ReadoutSwitches;
}

/** The three answers to Settings' Theme row. */
export type Theme = "system" | "dark" | "light";

/**
 * Which readouts are drawn: token use, cost, machine load and tool versions in the focused pane,
 * and what each pane runs in (#1010) beside that pane's own folder and branch.
 */
export interface ReadoutSwitches {
  tokens: boolean;
  cost: boolean;
  load: boolean;
  versions: boolean;
  python: boolean;
  node: boolean;
  kube: boolean;
}

/** Whether any readout of the focused pane is switched on, so its header draws the row at all. */
export function anyReadout(on: ReadoutSwitches): boolean {
  return on.tokens || on.cost || on.load || on.versions;
}

const READOUTS_OFF: ReadoutSwitches = {
  tokens: false,
  cost: false,
  load: false,
  versions: false,
  python: false,
  node: false,
  kube: false,
};
/** What Quiet chrome hid, which is not what a pane runs in: that came long after it. */
const READOUTS_ON: ReadoutSwitches = { ...READOUTS_OFF, tokens: true, cost: true, load: true, versions: true };

const THEMES: readonly Theme[] = ["system", "dark", "light"];

/**
 * The theme a stored record asks for, and the chrome id it could not place.
 *
 * A record from before spec 048 has a `chromeId` and no `theme`. Paper was the light
 * chrome and Glow and Graphite the two dark ones, so each becomes the theme of the same
 * appearance; `themeSync` on means the person was already following the system. An id
 * this build never shipped becomes Dark, and is handed back so the caller can say so
 * rather than repaint somebody's window with nothing said.
 */
export function themeFromStored(stored: Record<string, unknown>): {
  theme: Theme;
  unknownChrome: string | null;
} {
  if (typeof stored.theme === "string" && (THEMES as readonly string[]).includes(stored.theme)) {
    return { theme: stored.theme as Theme, unknownChrome: null };
  }
  if (stored.themeSync === true) return { theme: "system", unknownChrome: null };
  const chrome = stored.chromeId;
  if (chrome === "paper") return { theme: "light", unknownChrome: null };
  if (chrome === undefined || chrome === "glow" || chrome === "graphite") {
    return { theme: "dark", unknownChrome: null };
  }
  return { theme: "dark", unknownChrome: String(chrome) };
}

/**
 * The readout switches a stored record asks for.
 *
 * Quiet chrome off meant every readout was drawn, so a person who had switched it off
 * starts with those four on; on, or never set, starts with every one off, which is the
 * design's calm default.
 */
function readoutsFromStored(stored: Record<string, unknown>): ReadoutSwitches {
  const r = stored.readouts;
  if (typeof r === "object" && r !== null) {
    const o = r as Record<string, unknown>;
    return {
      tokens: o.tokens === true,
      cost: o.cost === true,
      load: o.load === true,
      versions: o.versions === true,
      python: o.python === true,
      node: o.node === true,
      kube: o.kube === true,
    };
  }
  return stored.quietChrome === false ? READOUTS_ON : READOUTS_OFF;
}

/**
 * What the operating system is set to, as far as Tervin can tell.
 *
 * Three states rather than two, and the third is the honest one. `"unreadable"` is a
 * host that could not answer — `window.theme()` is macOS 10.14+ only, and a future
 * Tauri could return a theme this build does not recognise — and it is kept apart from
 * `null`, which means nobody has asked yet. Collapsing them would leave Settings unable
 * to tell "starting up" from "this machine cannot do this", and the second one has to
 * be said out loud rather than shown as a switch that never moves.
 */
export type SystemAppearance = "light" | "dark" | "unreadable";

/**
 * Whether the window is dark.
 *
 * System follows what was observed, and a system not yet read or unreadable is dark: the
 * dark theme is the design's default, and guessing light on no evidence would be a flash
 * of the wrong window at every launch on a machine that cannot answer.
 */
export function themeIsDark(theme: Theme, system: SystemAppearance | null): boolean {
  if (theme === "system") return system !== "light";
  return theme === "dark";
}

/** Whether the terminal is on its dark surface: a dark window, or "Always dark". */
export function terminalIsDark(appearance: Appearance, system: SystemAppearance | null): boolean {
  return appearance.terminalColours === "dark" || themeIsDark(appearance.theme, system);
}

/**
 * Put the theme on the root: `dark` and `terminal-dark` (for "Always dark"), which
 * `theme.css` answers with its tokens, and the appearance for the WebView's own controls
 * and scrollbars. Two classes and two attributes on the root; no component is touched.
 */
export function applyTheme(
  appearance: Appearance,
  system: SystemAppearance | null,
  root: HTMLElement = document.documentElement,
): void {
  const dark = themeIsDark(appearance.theme, system);
  root.dataset.appearance = dark ? "dark" : "light";
  root.style.colorScheme = dark ? "dark" : "light";
  root.classList.toggle("dark", dark);
  root.classList.toggle("terminal-dark", appearance.terminalColours === "dark");
}

/**
 * How one pane is drawn: the workspace's appearance, with a profile's overrides on top.
 *
 * A function over both records rather than fields copied onto the pane at launch, so a
 * pane with no overrides follows every workspace change — including the theme moving
 * under "follow the system" — while a pane that overrode the palette keeps its own.
 *
 * **The theme is not overridable and that is deliberate.** A terminal profile can name
 * a palette, because the sixteen colours are the profile's whole subject; it cannot name
 * a theme, because the theme is the furniture around every pane at once and a single
 * pane cannot repaint the window it is in.
 *
 * The unknown-palette rule is the honest half. A profile can name a palette that is not
 * installed here: written on another machine, or the custom one it named was deleted.
 * Falling through to `findPalette` would paint that pane in `tervin-dark`, which is a
 * third answer nobody chose; falling back to the workspace palette leaves the pane
 * looking like every other pane, which is the recoverable end of a missing palette.
 * Settings names the missing id beside the profile rather than leaving it to be
 * noticed.
 */
export function paneAppearance(
  appearance: Appearance,
  system: SystemAppearance | null,
  pane: Pick<Pane, "themeId" | "fontFamily" | "fontSize"> | undefined,
): { paletteId: string; dark: boolean; fontFamily: string; fontSize: number } {
  return {
    // The pane field is still called `themeId`: it is a stored row, on a pane and on a
    // terminal profile's `theme_id` column, and the ids in it did not change. Renaming
    // the column would be a migration in Rust for a word.
    paletteId:
      pane?.themeId && paletteExists(pane.themeId) ? pane.themeId : appearance.themeId,
    dark: themeIsDark(appearance.theme, system),
    fontFamily: pane?.fontFamily || appearance.fontFamily,
    fontSize: pane?.fontSize ?? appearance.fontSize,
  };
}

/**
 * The furthest an inactive pane may be faded.
 *
 * Half, and the reason is what the layer covers. It sits over the whole pane, so it
 * mutes the accent hairline the visual bell draws there in the same proportion — and a
 * bell that rang in a pane you are *not* looking at is the case that mark exists for.
 * At 0.5 the pane's output and its bell are both still legible at a glance; nearer 1 a
 * pane stops showing anything, which is hiding rather than de-emphasising.
 *
 * Read by the Settings slider and by the pane that draws the layer, so the control
 * cannot come to offer a value the renderer would refuse.
 */
export const MAX_INACTIVE_PANE_DIM = 0.5;

/**
 * The dim actually applied, from whatever the persisted record holds.
 *
 * The stored value is JSON in the workspace database rather than a control's output:
 * a row written by a future version, or edited by hand, could otherwise paint a pane
 * out completely — and a pane showing nothing gives no clue that Settings is the way
 * back. A non-number means the record is not one this build understands, and the
 * honest reading of that is the default, which is off.
 */
export function clampPaneDim(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), MAX_INACTIVE_PANE_DIM);
}

const DEFAULT_TERMINAL_FONT =
  '"JetBrains Mono", "JetBrainsMono Nerd Font", "MesloLGS NF", "Berkeley Mono", "Iosevka", ui-monospace, Menlo, monospace';

/** The default before spec 048 bundled JetBrains Mono. A record holding it chose nothing. */
const PREVIOUS_DEFAULT_TERMINAL_FONT =
  '"MesloLGS NF", "JetBrainsMono Nerd Font", "Berkeley Mono", "JetBrains Mono", "Iosevka", ui-monospace, Menlo, monospace';

export const DEFAULT_APPEARANCE: Appearance = {
  ghosttyConfig: false,
  themeId: DEFAULT_PALETTE_ID,
  // JetBrains Mono is bundled (`design/fonts.css`), so it is the face on every machine. The
  // Nerd Fonts behind it still draw what it lacks: powerlevel10k and starship glyphs are
  // private-use codepoints, and the WebView falls back per character.
  fontFamily: DEFAULT_TERMINAL_FONT,
  fontSize: 13,
  lineHeight: 1.4,
  // xterm's own: `normal` and `bold`.
  fontWeight: 400,
  fontWeightBold: 700,
  letterSpacing: 0,
  minimumContrast: 1,
  terminalImage: false,
  terminalImageStrength: 10,
  terminalPaddingX: 16,
  terminalPaddingY: 14,
  fullScreenPadding: true,
  compactCommands: false,
  interfaceZoom: 1,
  ligatures: false,
  gridLigatures: false,
  inlineSuggestions: false,
  commandColours: false,
  hideSecrets: false,
  hideSecretPatterns: [],
  dictation: false,
  dictationLanguage: "",
  shellSuggestions: false,
  completions: "key",
  suggestionAcceptKey: "right",
  graphemes: false,
  cursorStyle: "block",
  cursorBlink: true,
  copyOnSelect: false,
  focusFollowsMouse: false,
  tmuxKeys: false,
  pasteOnClick: "off",
  visualBell: true,
  audibleBell: false,
  clipboardWrites: "ask",
  blocksEnabled: true,
  scrollback: 10_000,
  scrollOnInput: true,
  guessTyping: true,
  commandField: false,
  pasteHistory: true,
  wordSeparators: " ()[]{}',\"`;<>",
  screenReaderMode: false,
  optionAsMeta: "both",
  composerMode: "native",
  editorVim: false,
  fileAutosave: false,
  formatOnSave: false,
  tabBarPosition: "top",
  tabStripHidden: false,
  tabCloseSide: "right",
  language: "system",
  tabCycle: "recent",
  sideTabFolder: true,
  sideTabBranch: true,
  sideTabChanges: true,
  sideTabAgent: true,
  explorerVisible: false,
  explorerSide: "left",
  explorerShowHidden: false,
  explorerShowIgnored: false,
  newButtonAction: "tab",
  newTabOpens: "terminal",
  ...START_FOLDERS,
  keyHints: false,
  restoreSession: true,
  keepTerminals: true,
  attachPrefix: "",
  pauseAgentsAfter: 0,
  inactivePaneDim: 0,
  theme: "dark",
  terminalColours: "follow",
  readouts: READOUTS_OFF,
};

/**
 * The appearance record as this build understands it, from whatever was stored.
 *
 * Two jobs, and both are about a row written by a build that is not this one.
 *
 * The unknown fields go. A record from before spec 20.4 holds `lightThemeId` and
 * `darkThemeId`, which named whole themes; there are no whole themes, so keeping them
 * would re-persist two keys nothing reads and leave the next reader wondering which of
 * three fields decides the theme.
 *
 * The theme is carried forward rather than defaulted. A stored `theme` wins; a record
 * from before spec 048 has `themeSync` and `chromeId` instead, which `themeFromStored`
 * reads, and the three keys that went with the chromes (those two and `quietChrome`,
 * which `readoutsFromStored` reads) are dropped so they are never written back.
 *
 * A record from before spec 20.4 has no `chromeId` either. Then the workspace's light or
 * dark came from whichever fused theme was in force, and `TerminalPalette`'s `drawnFor`
 * is that same flag, so a user who was on Tervin Light opens light and one who was on
 * Nocturne opens dark, which is what they had. **`RENAMED_PALETTES` is consulted here
 * and nowhere else on this path**: spec 20.4 renamed `paper` to `parchment`, so a stored
 * `paper` resolves to the default `tervin-dark`, whose `drawnFor` would send every Paper
 * user dark. Reconstructing the brightness is not the same act as resolving the palette,
 * and only the second is a choice the user made: the palette still reports
 * `matched: false` and still says so. An id that names nothing and is not a known rename
 * opens dark, because there is no evidence about it.
 */
export function appearanceFromStored(stored: unknown): Appearance {
  if (typeof stored !== "object" || stored === null) return DEFAULT_APPEARANCE;
  const rest: Record<string, unknown> = { ...(stored as Record<string, unknown>) };
  delete rest.lightThemeId;
  delete rest.darkThemeId;
  // And `wellForm`, which chose between the two prototypes of the glass well while there
  // were two. Form B was deleted on 2026-09-13 and the field went with it, so a row written
  // before then names a setting this build has no arm for; keeping it would re-persist a key
  // nothing reads, which is what the two deletes above exist to prevent.
  // `drops_the_well_form_a_record_written_before_the_prototype_was_deleted_holds` holds it.
  delete rest.wellForm;
  if (rest.fontFamily === PREVIOUS_DEFAULT_TERMINAL_FONT) delete rest.fontFamily;

  const readouts = readoutsFromStored(rest);
  let chromeId = rest.chromeId;
  if (typeof chromeId !== "string") {
    const themeId = typeof rest.themeId === "string" ? rest.themeId : DEFAULT_APPEARANCE.themeId;
    const drawnFor = RENAMED_PALETTES[themeId] ?? themeId;
    chromeId = findPalette(drawnFor).drawnFor === "light" ? "paper" : "graphite";
  }
  const theme = themeFromStored({ ...rest, chromeId }).theme;
  delete rest.chromeId;
  delete rest.themeSync;
  delete rest.quietChrome;

  return withinLook(
    {
      ...DEFAULT_APPEARANCE,
      ...(rest as Partial<Appearance>),
      terminalColours: rest.terminalColours === "dark" ? "dark" : "follow",
      tabCycle: rest.tabCycle === "position" ? "position" : "recent",
      dictation: rest.dictation === true,
      dictationLanguage: typeof rest.dictationLanguage === "string" ? rest.dictationLanguage : "",
      hideSecretPatterns: Array.isArray(rest.hideSecretPatterns)
        ? rest.hideSecretPatterns.filter((p): p is string => typeof p === "string")
        : [],
      readouts,
      theme,
    },
    DEFAULT_APPEARANCE,
  );
}

/**
 * Clear the bell marker on the named panes.
 *
 * Returns the same object when nothing was marked, which is the overwhelmingly common
 * case: every click on a pane and every tab selection runs through here, and a new
 * `panes` object each time would rerender every pane in the workspace for nothing.
 */
function withoutBell(
  panes: Record<string, Pane>,
  paneIds: string[],
): Record<string, Pane> {
  const marked = paneIds.filter((id) => panes[id]?.bell);
  if (marked.length === 0) return panes;
  const next = { ...panes };
  for (const id of marked) next[id] = { ...next[id]!, bell: false };
  return next;
}

/** Drop the finished-command markers for the named panes. Same identity rule as above. */
function withoutFinished(
  finished: Record<string, FinishedBlock>,
  paneIds: string[],
): Record<string, FinishedBlock> {
  const marked = paneIds.filter((id) => finished[id]);
  if (marked.length === 0) return finished;
  const next = { ...finished };
  for (const id of marked) delete next[id];
  return next;
}

/**
 * A tab's tree is about to change shape, so every pane in it may be re-parented.
 *
 * `PaneTree` mirrors the tree in React elements, so a reshape moves panes through the
 * element tree — a leaf becoming a split, a two-way split collapsing back to a leaf, two
 * leaves exchanging pane ids. React cannot carry a component across a move like that: it
 * unmounts the old one and mounts a new one, and `TerminalPane`'s unmount is where the
 * PTY is closed. Splitting a pane therefore used to kill the shell it was splitting and
 * hand back a fresh one, silently, with the scrollback gone.
 *
 * Marking is deliberately generous — the whole tab, including panes that turn out not to
 * move and the pane being removed — because over-marking cannot do harm: the teardown
 * also requires the pane's record to still exist, and a pane that is really gone has had
 * its record deleted by the action that removed it. Under-marking closes a shell.
 */
function markReshape(root: PaneNode | null | undefined): void {
  if (!root) return;
  for (const paneId of listPanes(root)) beginPaneMove(paneId);
}

/**
 * The panes the user can actually see right now.
 *
 * Empty unless the terminal surface is the one on screen. Panes stay mounted behind
 * History, Plan, Agents and Review — hidden rather than unmounted, because unmounting one
 * closes its PTY and a command that dies when you look away is not a background command —
 * so "mounted" stopped being the same question as "visible", and every marker that exists
 * to say *you cannot see this* has to ask the second one.
 */
function visiblePanes(state: WorkspaceState): string[] {
  if (state.surface !== "terminal") return [];
  // A zoom hides this tab's other panes and is not subtracted here, so a marker for one
  // of them can be answered by a tab the user cannot actually see the pane in. Left that
  // way on purpose: `setActiveTab` clears a whole tab's markers for the same reason, and
  // splitting the two rules apart would mean a sibling's dot staying lit on the tab in
  // front of the user with no way to reach it except unzooming.
  // One that a floating pane covers has not been looked at, nor one behind another in its split
  // or in a column scrolled away: their waiting stays marked until they are.
  const { under } = stacked(state);
  return shownTabs(state)
    .flatMap((tab) => (tab.root ? panesInSight(tab.root, state.columnViews) : []))
    .filter((id) => !under.has(id));
}

/**
 * Everything changing surface does besides changing the surface.
 *
 * Extracted because there are three doors into it now — `setSurface` and the two routes
 * between a Thread and its pane — and the two markers below are answered by *arriving*
 * rather than by pressing the dock. A reveal that set `surface` on its own would leave a
 * bell lit on the pane it just put in front of you, which is the marker saying "you have
 * not seen this" over the thing you are looking at.
 */
function surfaceMove(
  state: WorkspaceState,
  surface: Surface,
): Pick<WorkspaceState, "surface" | "panes" | "finishedBlocks" | "unseenLogErrors" | "failedDelivery"> {
  // Coming back to the panes answers the markers that were only there because the
  // panes could not be seen — the same answer selecting a tab gives, arriving through
  // the other door. Without this a bell rung while History was open could only be
  // cleared by clicking a tab that was already selected.
  //
  // Asked of the state as it is about to be, so it is the same question the marking
  // code asks rather than a second copy of it that can drift.
  const shown = visiblePanes({ ...state, surface });
  return {
    surface,
    panes: withoutBell(state.panes, shown),
    finishedBlocks: withoutFinished(state.finishedBlocks, shown),
    // Arriving at Debug is what answers its badge, for the same reason arriving at
    // the panes answers theirs: the marker exists because the lines could not be
    // seen, and now they can. Cleared on arrival rather than on scroll — a count of
    // errors you have not read to the bottom of would need a record of where you
    // read to, and there is no such record and no honest way to guess one.
    unseenLogErrors: surface === "diagnostics" ? 0 : state.unseenLogErrors,
    // Settings holds the delivery log that names it, so arriving there answers it.
    failedDelivery: surface === "settings" ? null : state.failedDelivery,
  };
}

/**
 * Whether zone 4, the context inspector, is drawn.
 *
 * Three conditions, and only the first is the user's. The Agents surface *is* the
 * Thread — `ThreadPanel` fills it — so an inspector beside it would be the same Thread
 * twice in one window; there it is not drawn and `⌘B` says why instead of toggling a
 * column nobody would see move. Below `inspectorMinWidth` in `App.tsx` the window cannot
 * hold both without taking the well under 80 columns, which is spec 15.8's
 * collapse-never-squeeze rule applied to the one optional column.
 *
 * Both of the last two are conditions the user cannot press their way out of, which is
 * why they are read here rather than folded into `inspectorOpen`: the preference goes on
 * meaning what it meant, and the column comes back when the reason for its absence does.
 */
export function inspectorVisible(state: WorkspaceState): boolean {
  return state.inspectorOpen && !state.inspectorForceClosed && state.surface !== "agents";
}

/**
 * The Thread the inspector is showing: the pinned one, the one holding a question the
 * user moved here, or the focused one.
 *
 * Pinning is what "never permanent" allows and what spec 15.1 kept from the old tab
 * strip — the subject freezes, the panel is still closable. A pin naming a Thread that
 * is no longer in the store resolves to nothing rather than to the focused Thread,
 * because silently following the focus is exactly what the pin was pressed to stop.
 *
 * **The deferred request holds the panel by derivation rather than by a pin.** Moving a
 * question here has to stop the panel following the focus away — otherwise the button
 * puts the request somewhere the user is about to leave — and the obvious way to do that
 * was for `ApprovalSheet` to press Pin on the user's behalf. It is the wrong instrument:
 * a pin is durable state and nothing retracts it, so one answered request left the
 * inspector frozen on that Thread for the rest of the session, with a *Unpin* button the
 * user never pressed Pin on as the only clue. Derived here instead, the hold lasts
 * exactly as long as the request is pending and needs nothing to clear it — the same
 * argument `approvalSheetOpen` makes for deriving its own visibility.
 *
 * A pin the user did press still wins, which is what makes pinning something else a way
 * out of a question you would rather answer in the sheet: `inspectorRequest` then finds
 * nothing here and `approvalSheetOpen` puts the sheet straight back.
 */
export function inspectorSubjectId(state: WorkspaceState): string | null {
  if (state.inspectorPin !== null) {
    return state.threads[state.inspectorPin] ? state.inspectorPin : null;
  }
  const deferred = state.pendingApprovals.find((r) => r.id === state.deferredApprovalId);
  if (deferred?.thread_id && state.threads[deferred.thread_id]) return deferred.thread_id;
  return state.activeThreadId;
}

/**
 * The pending request the inspector's thread card is showing, if there is one.
 *
 * The first request belonging to the subject Thread. A request with no `thread_id` —
 * a command Tervin classified in a pane — belongs to no Thread and is never this.
 */
export function inspectorRequest(state: WorkspaceState): api.ApprovalRequest | null {
  // Nothing while the panel is not drawn. This is load-bearing rather than tidy:
  // `approvalSheetOpen` asks this question to decide whether it may step aside, and an
  // answer that ignored visibility would keep the sheet off the screen after the user
  // closed the inspector — leaving a pending request with nowhere at all to be answered.
  if (!inspectorVisible(state)) return null;
  const subject = inspectorSubjectId(state);
  if (subject === null) return null;
  return state.pendingApprovals.find((r) => r.thread_id === subject) ?? null;
}

/**
 * Where a History row's detail is drawn, and — when it is not the inspector — why not.
 *
 * History used to draw a row's detail *under* the row, which pushed every row beneath it
 * down the page: opening the thing you were looking at moved everything else you were
 * looking at. Zone 4 is a column that is already there and already the width a detail
 * wants, so the detail goes there and the list stops reflowing.
 *
 * Zone 4 is not always available, and this function is the one place that decides. The
 * reason travels with the answer rather than being re-derived by the surface, because
 * the surface has to *say* which of the three it hit — a detail that quietly went
 * somewhere else is the defect this replaces wearing different clothes.
 *
 * The three, in the order they are asked:
 *
 *  - **`narrow`.** `inspectorForceClosed` is `App`'s answer, not the user's: below
 *    `inspectorMinWidth` the column cannot be drawn beside a well of 80 columns. Asked
 *    first even though `closed` is the commoner state, because it outranks it — at that
 *    width pressing `⌘B` is refused too, so "the inspector is closed" would name a
 *    condition the reader could not act on.
 *  - **`closed`.** The user has zone 4 shut. Actionable, and the one of the three that
 *    is one keystroke from being false.
 *  - **`request`.** A permission request the user moved into the panel is on it. See the
 *    tenancy rule at the top of `ContextInspector.tsx`: a question outranks a row,
 *    because `approvalSheetOpen` steps the modal aside exactly while the inspector is
 *    holding that request, and a Block card drawn over the thread card would leave the
 *    request with nowhere at all to be answered.
 *
 * In every one of the three the detail falls back to the body under the row, which is
 * the rendering History has always had. Refusing to show it at all was the alternative
 * and is worse: the inline body works, and a narrow window is not a reason to take a
 * capability away.
 */
export function historyDetailPlace(
  state: WorkspaceState,
): { where: "inspector" } | { where: "list"; why: "narrow" | "closed" | "request" } {
  if (state.inspectorForceClosed) return { where: "list", why: "narrow" };
  if (!state.inspectorOpen) return { where: "list", why: "closed" };
  if (inspectorRequest(state) !== null) return { where: "list", why: "request" };
  return { where: "inspector" };
}

/**
 * The Block the inspector is showing, or null while its subject is a Thread.
 *
 * Surface-scoped on purpose: the panel is beside whatever is on screen, so a Block card
 * left standing beside the Terminal surface would be a panel about a row nobody can see.
 * The selection itself is *kept* while you are away — leaving History and coming back
 * puts you back where you were — and it is resolved against the rows in hand rather than
 * stored as a copy of one, so a row that fell out of the current query resolves to
 * nothing instead of to a card that has quietly stopped matching the list beside it.
 */
export function inspectorBlockId(state: WorkspaceState): string | null {
  if (state.surface !== "history") return null;
  if (historyDetailPlace(state).where !== "inspector") return null;
  return state.historyBlockId;
}

/**
 * Where this request goes if it leaves the sheet, or null if there is nowhere.
 *
 * The sheet offers the move only when pressing it would actually put the request in
 * front of the user. Anything else is a button that closes a dialog and leaves the
 * question nowhere, which is worse than not offering the move at all.
 *
 * Two surfaces can hold a question the sheet has let go of, and they are not
 * interchangeable:
 *
 * - **`"inspector"`**, zone 4's thread card, on every surface that draws zone 4. It
 *   shows one Thread, so the request has to belong to a Thread the workspace knows
 *   about and be the one that Thread's card would show.
 * - **`"queue"`**, the Agents surface's inbox band, drawn there and nowhere else. It
 *   lists *every* pending request in the order they were asked, including the ones that
 *   belong to no Thread at all — a command a rule held, a trigger's command — which is
 *   the case the inspector cannot take.
 *
 * **Agents used to be excluded outright** on the grounds that zone 4 is not drawn there.
 * That was true of the inspector and it left the queue unreachable: the queue is mounted
 * only on Agents, it draws nothing when it is empty, and the sheet's own scrim covered
 * it at z-index 100 every time it was not. A queue nobody can reach is not a queue, and
 * a request with no Thread had no hand-off anywhere in the product.
 *
 * **`inspectorForceClosed` guarded both arms and now guards one, because the basis the
 * queue's half rested on is gone.** It was a *proxy*: what the flag records is that the
 * window is too narrow for the well plus the inspector, and what mattered to the queue was
 * `App`'s `NARROW`, below which a two-column surface collapsed and the Agents list column
 * went behind a button. The proxy erred safe, refusing the move on some windows that would
 * still have drawn the queue, and it was written down here rather than papered over.
 *
 * `NARROW` is deleted. The window minimum is 1280 by 760, so the width it named cannot be
 * reached, and the Agents surface has been one full-width column since the redesign in any
 * case: there is no width at which the queue is not drawn. A width gate on that arm is
 * therefore a refusal with nothing behind it, which is the shape this file refuses
 * everywhere else, so it is gone rather than kept as a conservative guess.
 *
 * The basis the queue's arm has instead is the one it always really had: **the queue is
 * mounted on Agents and nowhere else**, so the surface is the whole condition. The
 * inspector's arm keeps the flag, where it is not a proxy for anything: below that width no
 * second column is drawn whatever the preference says.
 */
export function deferralTarget(
  state: WorkspaceState,
  request: api.ApprovalRequest,
): "inspector" | "queue" | null {
  // Before the Thread conditions rather than after them: the queue takes a request that
  // belongs to no Thread, which is exactly the request the inspector cannot show. And
  // before the width condition, which is the inspector's alone: the Agents surface is one
  // full-width column at every width the window config permits, so the queue is drawn
  // whenever this surface is.
  // A Role filter there leaves some requests out, and one of those is not drawn on it at all.
  if (state.surface === "agents") return onAgents(state, request.thread_id) ? "queue" : null;
  // The condition pressing the button cannot fix, for the inspector's arm. The move may
  // open a *closed* inspector, which is why this does not simply ask `inspectorVisible`;
  // below the width threshold no second column is drawn whatever the preference says, so
  // the move would close the sheet, place the request nowhere, and `approvalSheetOpen`
  // would put the sheet straight back. A button that flickers a dialog is worse than one
  // that was never offered.
  if (state.inspectorForceClosed) return null;
  if (request.thread_id === null || !state.threads[request.thread_id]) return null;
  return state.pendingApprovals.find((r) => r.thread_id === request.thread_id)?.id === request.id
    ? "inspector"
    : null;
}

/**
 * The pending requests a Thread is holding, in the order they were asked.
 *
 * A request belongs to a pane only through its Thread: `ApprovalRequest` carries no pane
 * id, and a command Tervin classified in a pane has `thread_id: null`, so such a request
 * is never drawn in a guessed pane.
 */
export function approvalsForThread(
  pending: readonly api.ApprovalRequest[],
  threadId: string | null,
): api.ApprovalRequest[] {
  return threadId ? pending.filter((r) => r.thread_id === threadId) : [];
}

/** The Thread whose requests this pane draws: the one it runs, or the one whose conversation it shows. */
export const paneThread = (pane: Pane | undefined): string | null =>
  pane?.threadId ?? conversationOf(pane?.content) ?? null;

/** The pane that draws the request, or null when no open pane runs or shows the Thread that asked. */
export function paneForRequest(state: WorkspaceState, request: api.ApprovalRequest): string | null {
  if (!request.thread_id) return null;
  for (const [id, pane] of Object.entries(state.panes)) {
    if (paneThread(pane) === request.thread_id) return id;
  }
  return null;
}

/**
 * Whether this pane is drawing an approval, which is when it refuses typing.
 *
 * The card takes no focus, so the keyboard stays wherever it was; what stops plain Return
 * from answering the agent's own prompt, or running a line in the shell, is the pane
 * declining the keystroke. One predicate, so the card and the refusal cannot disagree
 * about which panes those are.
 */
export function paneHoldsApproval(state: WorkspaceState, paneId: string): boolean {
  return approvalsForThread(state.pendingApprovals, state.panes[paneId]?.threadId ?? null).length > 0;
}

/**
 * The one request Cmd+. would deny from the keyboard at `target`, or null.
 *
 * Only the request the card shows (the pane's first), only while the keyboard is in that
 * pane's grid or on that card, and only when a refusal still reaches the agent: a request
 * Tervin cannot stop, a deadline passed or unreadable, a dialog in the pane, or any overlay
 * makes it null, and Cmd+. is then Interrupt as anywhere else. Read from the focused element
 * at the moment of the key, so a press can never answer a request in a pane it is not in.
 */
export function keyedApproval(
  target: Element | null,
  state: WorkspaceState,
): api.ApprovalRequest | null {
  if (!target || state.surface !== "terminal" || overlayOpen(state)) return null;
  const grid = target.classList.contains("xterm-helper-textarea");
  // A field on the card (the token limit) holds its own keys.
  const field = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
  if (!grid && (field || !target.closest("[data-approval-card]"))) return null;
  const paneId = target.closest("[data-pane]")?.getAttribute("data-pane");
  if (!paneId) return null;
  const request = approvalsForThread(state.pendingApprovals, paneThread(state.panes[paneId]))[0];
  if (!request?.interceptable) return null;
  // Strictly before the deadline, and an unreadable one counts as passed: a refusal that may
  // not arrive is not offered on a key (`answerStillReaches` leans the other way on purpose).
  if (request.holds_until && !(Date.parse(request.holds_until) > Date.now())) return null;
  return request;
}

/**
 * The request the modal sheet is about: the first one no pane is drawing.
 *
 * A request whose Thread runs in a pane is answered in that pane (`ApprovalCard`), and the
 * waiting slot goes to it. Everything else (a command a rule held in a pane with no Thread,
 * a Thread with no pane) is still the sheet's.
 */
export function sheetRequest(state: WorkspaceState): api.ApprovalRequest | null {
  return state.pendingApprovals.find((r) => paneForRequest(state, r) === null) ?? null;
}

/**
 * Whether the modal approval sheet is on screen.
 *
 * A pending request puts it there, unless the user moved that exact request somewhere
 * else *and* that somewhere is still showing it. Derived rather than stored, so closing
 * the inspector, changing surface, narrowing the window or pinning something else brings
 * the sheet straight back — there is no state to go stale and no request that can end up
 * with nowhere to be answered.
 *
 * The sheet remains the default on purpose, on Agents as much as anywhere else. It
 * carries the whole disclosure — risk categories, side effects, where the command is
 * pointed, and the sentence saying when Tervin cannot actually block the action — and
 * neither a 330px card nor a queue row is the place to meet a critical request for the
 * first time. What the user moves is one request they have already read; the next one
 * gets the sheet again.
 */
export function approvalSheetOpen(state: WorkspaceState): boolean {
  const request = sheetRequest(state);
  if (!request) return false;
  if (state.deferredApprovalId !== request.id) return true;
  // The queue lists every pending request, so it is holding this one by construction.
  // `deferralTarget` is asked rather than the surface read directly, because that function
  // is where the conditions live and a second copy of them here is the divergence this
  // store keeps refusing. It used to also cover a window narrowed after the move, which
  // collapsed the column behind a button; nothing collapses now, so what is left is the
  // surface, asked through the one function that answers it.
  if (deferralTarget(state, request) === "queue") return false;
  return inspectorRequest(state)?.id !== request.id;
}

/**
 * Whether anything is layered over the workspace.
 *
 * The terminal must not hold keyboard focus while it is. A pane holding focus
 * under a dialog means a keystroke meant for the dialog reaches the shell, and
 * `Return` in an approval sheet would run a command — so this is a correctness
 * question, not a polish one.
 */
export function overlayOpen(state: WorkspaceState): boolean {
  return (
    state.paletteOpen ||
    state.searchOpen ||
    // Universal search, and it has to be here for the ordinary reason: it is a query
    // field with a list under it, so a pane still holding the keyboard would send what
    // was typed into the box to the shell instead of to the box.
    state.universalSearchOpen ||
    // Settings is deliberately absent, and its absence is the phase 2b decision rather
    // than an omission: it is a surface now, so the terminal is already off screen when
    // it is on and there is no layer for a keystroke to fall through.
    state.connectionsOpen ||
    state.savedCommandsOpen ||
    state.savedPromptsOpen ||
    state.webPageOpen ||
    // Its Return makes or cancels a profile of sign-ins.
    state.keptSignIns !== null ||
    state.hostText !== null ||
    state.workspaceDirOpen ||
    // The panel that submits command lines into a pane. It has to be here for the
    // ordinary reason and for one of its own: Return in a fill field would otherwise
    // reach the shell under it, which is the pane the sequence is about to be typed at.
    state.workflowsOpen ||
    // The notebook panel. It has text fields for prose and for commands, so Return in
    // one of them would otherwise reach the shell that a cell is about to be typed at.
    state.notebooksOpen ||
    // The file viewer. It has no text field of its own, but it scrolls, and the arrow
    // keys have to move the file rather than the shell's history.
    state.markdownFile !== null ||
    state.commandHistoryOpen ||
    // A text box whose Return asks the model; it must not reach the shell under it.
    state.describeCommandOpen ||
    // A Return meant for Cancel or Run must not reach the shell under it.
    state.commandFile !== null ||
    state.tabTemplate !== null ||
    state.directoryJumpOpen ||
    state.pasteHistoryOpen ||
    state.completionMenu !== null ||
    state.referenceOpen ||
    state.welcomeOpen ||
    state.profileMenuOpen ||
    state.pendingClose !== null ||
    state.pendingCopy !== null ||
    // The sheet, not the request. The guard exists because a dialog is holding the
    // keyboard; a request being answered in the inspector instead has no dialog, and
    // muting the terminal for it would leave someone unable to type with nothing on
    // screen to explain why.
    approvalSheetOpen(state)
  );
}

/**
 * Which of the keymap's five contexts a keystroke aimed at an element resolves in.
 *
 * This was an expression inside `App`'s key handler, and it moved here the moment a
 * second reader appeared: the hint bar names the bindings in force, which means asking
 * the same question about `document.activeElement` that the handler asks about
 * `event.target`. Two copies of it would be two answers, and the bar would eventually
 * name a chord the resolver does not fire — the same defect as a chord written out as a
 * literal beside a control, arrived at one context at a time.
 *
 * An overlay wins over whatever holds focus, because `overlayOpen` is the single guard
 * and a pane can still be the document's active element underneath a dialog. Below
 * that the element decides: a pane's grid or card while it draws a request Cmd+. may deny
 * is `approval` (`keyedApproval`), inside a pane is `terminal`, any other text field is
 * `composer`, and everything else is `global`.
 *
 * **"Inside a pane" is not the same as "on the well", and the difference is a text
 * field.** A pane draws two of its own — the scrollback search pattern, and the header's
 * rename box — and both are inside `.terminal-surface`, so a test written as "is it in a
 * pane" resolved a keystroke aimed at either of them in the `terminal` context. Which
 * means ⌘D split the pane while somebody was typing a name into it, and ⌘W could close
 * the pane out from under the field renaming it. Those fields hold the keyboard, so what
 * they are is composers that happen to be drawn on the well.
 *
 * The exception is why the order was this way round to begin with, and it has to stay
 * stated: `.xterm-helper-textarea` **is** a `<textarea>` inside a pane, and it is the
 * element every real keystroke in a terminal lands on. Naming it here is the whole of
 * the carve-out — every test in this repository that types at a pane dispatches at that
 * class, which is what makes this a check against the real element rather than against a
 * description of it.
 */
export function keyContextFor(target: Element | null, state: WorkspaceState): KeyContext {
  if (overlayOpen(state)) return "overlay";
  if (keyedApproval(target, state)) return "approval";
  // A command's box is no composer: Escape there interrupts no agent (#1032).
  if (target?.hasAttribute("data-command-field")) return "global";
  const field = target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";
  const grid = target?.classList.contains("xterm-helper-textarea") ?? false;
  if (target?.closest(".terminal-surface")) return field && !grid ? "composer" : "terminal";
  if (field) return "composer";
  return "global";
}

/**
 * How many tasks the workspace mirrors from the host's registry.
 *
 * Sixty-four, which is `tasks::MAX_TASKS` in `crates/tervin-app/src/tasks.rs`, and it
 * is that number because this list may not be longer than the thing it mirrors. The
 * host announces a task when it starts and again when it ends, and it announces
 * nothing at all for one its own bound has already evicted — so a mirror without this
 * cap would keep a row the host can no longer describe, and the row it would keep
 * longest is one that says "running" about work nobody can report the end of.
 *
 * The two bounds are held equal by hand rather than by a shared definition, which is
 * what a comment on each side is for: the number crosses no wire.
 */
const MAX_MIRRORED_TASKS = 64;

/**
 * One `cost.updated`: how many tokens it added, and when the runtime said so.
 *
 * @see WorkspaceState.costPoints, which holds these per Thread and bounds them.
 */
export interface CostPoint {
  /**
   * Tokens this snapshot added over the one before it, clamped at zero.
   *
   * A delta and never a total: see {@link WorkspaceState.costPoints}.
   */
  delta: number;
  /**
   * When the runtime said it, in epoch milliseconds, or `NaN` where its stamp would not
   * parse.
   *
   * **`NaN` rather than dropping the point**, because the delta beside it *was* observed
   * and losing a measurement to keep a clock tidy is the wrong trade. What is not honest is
   * a repair: an interpolated stamp is a moment nobody observed. The reader decides — see
   * `surfaces/terminal/tokenline.ts`, which puts the whole series back on even spacing and
   * says on the card which axis it got.
   */
  at: number;
}

interface WorkspaceState {
  // layout
  surface: Surface;
  /** Width of the list column in a two-column surface, in pixels. Persisted. */
  listColumnWidth: number;
  /**
   * Whether zone 4, the context inspector, is on screen. Persisted.
   *
   * Not the same question as whether it is *drawn*: `inspectorVisible` is, and the
   * Agents surface is the difference. This is what the user asked for, so it survives a
   * visit to a surface that cannot show it.
   */
  inspectorOpen: boolean;
  /**
   * Whether the sidebar draws its labels in a window wide enough to hold them. Persisted.
   *
   * Two widths and no third: 256 with the labels, 64 with the icons alone. Below 1000px of
   * window the sidebar is the rail whatever this says, and this is not written then, so a
   * window dragged narrow and back wide returns to what was chosen. The preference is its
   * own settings row rather than a field on `Appearance`, which is the pattern
   * `listColumnWidth` and `inspectorOpen` already follow: `Appearance` is the blob a
   * terminal profile can overwrite, and how wide the navigation is drawn is not something
   * a profile has any business changing.
   *
   * Expanded on a fresh workspace, which is what spec 048's design opens on. The old rail
   * started collapsed; a stored `false` is still honoured, because it was only ever
   * written by somebody pressing the control.
   */
  railExpanded: boolean;
  /**
   * Whether the Terminal surface draws its Threads column and its agent graph dock.
   *
   * In the store since spec 048 so the palette can open either: the design draws neither,
   * and a column only its own chevron could reopen would be lost the day the chevron is.
   * `useTerminalSurface` reads the stored choice into these and writes it back.
   */
  threadsColumnOpen: boolean;
  graphDockOpen: boolean;
  /**
   * Whether Review draws the repository (`GitPanel`) beside its change sets.
   *
   * Closed by default since the fidelity pass: the design puts the change-set list
   * directly beside the sidebar. The palette's "Show the repository beside Review" opens
   * it, the way it opens the Terminal surface's undrawn columns. Not persisted.
   */
  repositoryColumnOpen: boolean;
  /**
   * Whether the person pinned the Agents panel at the Terminal's right
   * (`design/screens/Wide.png`, spec 048 T066). Off by default, as the design calls it
   * optional; ⌘B and the palette pin it, its close mark unpins it, and the answer is stored
   * as `agentsPanelPinned` so a restart keeps it.
   */
  agentsPanelPinned: boolean;
  /**
   * The window's answer, kept apart from the person's as `inspectorForceClosed` is: true
   * while drawing the panel would take the well under eighty columns. Never stored.
   */
  agentsPanelForceClosed: boolean;
  /** What Board is showing. Not persisted: a launch opens on the tasks. */
  boardView: BoardView;
  /**
   * The Spec a Board card asked the Specs view to open, until that view has selected it.
   *
   * In the store because the card and the view are not mounted together: the press shows
   * the Specs view, which then reads this once its list has answered and clears it.
   */
  wantedSpec: string | null;
  /** The palette asked for the Requests group, which clears this once it is in view. */
  wantedRequests: boolean;
  /** What New task opens filled with, or null: a Block's (spec 012 US5). Taken once it opens. */
  newTaskFrom: NewTaskFrom | null;
  /** The Block each trigger's notice is about, by the notice's sentence. */
  noticeBlocks: Record<string, string>;
  /** What History is showing. Not persisted: a launch opens on the commands. */
  historyView: HistoryView;
  /** The Run a commit's line asked the Runs view to open, until that view has selected it. */
  wantedRun: string | null;
  /** What Review is showing. Not persisted, and back to the changes whenever Review is opened. */
  reviewView: ReviewView;
  reviewAt: ReviewAt;
  /** What the Graph surface is showing. Not persisted: a launch opens on the agents. */
  graphView: GraphSurfaceView;
  /**
   * The code maps read this session, one per source, and which one is drawn (spec 053 T009).
   *
   * In the store because the Graph surface is unmounted when it is left, and a map read
   * there is not read again on return: the cargo source runs a process. Not persisted (D8).
   * One drawn at a time and never merged (D10): two sources do not say their nodes are one.
   */
  codeMaps: Partial<Record<api.CodeMapSource, api.CodeMap>>;
  codeMapShown: api.CodeMapSource | null;
  /**
   * Raised, and `codeMaps` dropped, whenever `environment.project_root` changes (spec 053
   * FR-016). A press captures it with the root, and its answer is kept only while both are
   * still what it captured: a root string alone is defeated by A, then B, then A again.
   */
  codeMapGeneration: number;
  /**
   * The Agents view's own view, and the node its inspector is open on (spec 010 T022, T023).
   * In the store rather than the view because the toast that follows an Open brings the reader
   * back to one from another surface, and the view is unmounted while they are away. Not
   * persisted: a launch opens on Trace with nothing chosen.
   */
  fleetView: FleetView;
  fleetSelection: string | null;
  /**
   * The Role the Agents surface is narrowed to (spec 010 T041). The Graph's Roles inspector
   * sets it while Agents is unmounted. Not persisted, so a fresh launch shows every Thread.
   */
  agentsRoleFilter: { id: string; name: string } | null;
  /** What waits on a screen this project has switched off. Written by `lib/extras.ts` alone. */
  hiddenWaiting: WaitingItem[];
  /**
   * The Thread a Replay is playing, or null (spec 017 US4). A new object per press, so a second
   * Replay of the same Thread starts the playhead from zero again. The track draws this Thread
   * alone until the playhead is on the present, which ends it.
   */
  fleetReplay: { thread: string } | null;
  /**
   * Whether the window is too narrow to hold zone 4 beside the well. Not persisted.
   *
   * A second field rather than a mutation of the first, and that is the whole of what
   * spec 15.8 asks for: `inspectorOpen` stays the user's answer and this is the
   * layout's, so a window dragged narrow and back wide again reopens what was asked for
   * instead of having quietly forgotten it. Writing the force-close into `inspectorOpen`
   * would turn one narrow moment into a permanent preference, and the user would have no
   * way of knowing which of the two had happened.
   *
   * Absent from the settings database on purpose: it is re-derived from the window at
   * startup and on every resize, so a stored copy could only ever be stale.
   */
  inspectorForceClosed: boolean;
  /**
   * The Thread the inspector is frozen on, or null while it follows the focus.
   *
   * A thread id rather than the tagged `{ kind, id }` spec 15.1 sketches, because a
   * Thread is the only subject the inspector has: the Block, file, diff, test and task
   * subjects in that table have no card to show yet. A six-member union with one member
   * ever written is the `InspectorTab` shape that slice 15.1 deleted, so the pair
   * arrives with the second subject rather than before it.
   */
  inspectorPin: string | null;
  /**
   * The changed file Review is showing, or null for "whatever is first".
   *
   * Here rather than in the Review surface because the inspector's changed-file footer is
   * a cross-navigation: it selects a file *and* switches surface, and a surface that keeps
   * its selection in local state would mount showing the first file in the list instead
   * of the one that was clicked. Deliberately not persisted — which file you were
   * reading is about this visit, unlike how you were reading it.
   */
  reviewFile: string | null;
  /**
   * The host History opens pre-filtered on, or null when nobody handed one over.
   *
   * Here for the reason `reviewFile` is: the Connections panel's history link is a
   * cross-navigation — it chooses a host *and* switches surface — and History keeps
   * its filter in local state, so the choice has to survive the mount. Consumed
   * once: History reads it as its filter's starting value and clears it, so leaving
   * and returning does not resurrect a filter the user already walked away from.
   */
  historyHost: string | null;
  /**
   * A search handed to History by a "Show failed test" (spec 048 T075), consumed on
   * arrival the way `historyHost` is. Never stored.
   */
  historyQuery: string | null;
  /**
   * The Block whose detail the inspector is showing, or null.
   *
   * Here rather than in `HistorySurface` for the reason `reviewFile` is: zone 4 is a
   * *sibling* of the surface in `App.tsx`, not something inside it, so a selection kept
   * in the surface's own state could never reach the panel that draws it. The list and
   * the panel are two components with no ancestor between them but this store.
   *
   * An id and never a copy of the row. {@link inspectorBlockId} resolves it against the
   * rows the last query returned, so a selection that survived a filter change but not
   * the list resolves to nothing rather than to a card describing a row that is no
   * longer on screen.
   *
   * Not persisted, and not cleared on leaving History: which row you were reading is
   * about this visit, and coming back to the surface should put you where you were.
   */
  historyBlockId: string | null;
  paletteOpen: boolean;
  /**
   * The pane whose header is currently showing its rename field, if any.
   *
   * Only *which* pane is asking, never what has been typed into it: the text lives in
   * `PaneHead`'s own state, because an abandoned rename should leave no trace and
   * nothing outside that header can act on a half-typed name. What is here is the one
   * bit two other places need to set — the pane's context menu and the command palette
   * — and neither of them can reach into a component's local state.
   *
   * Deliberately **not** part of `overlayOpen`. Nothing is layered over the workspace:
   * this is a text field inside one pane, it holds the keyboard by being focused, and
   * `keyContextFor` resolves a keystroke aimed at it in the `composer` context — which
   * is what stops ⌘D from splitting the pane somebody is naming. Adding it to the guard
   * would mute the terminal in every *other* pane as well, over a field none of them
   * contains.
   */
  renamingPaneId: string | null;
  searchOpen: boolean;
  /**
   * The universal-search overlay: one query over Blocks, prompts, files and commits.
   *
   * A second flag rather than a mode of `searchOpen` above, because the two are not the
   * same feature wearing different settings. That one is find-in-this-terminal: it runs
   * inside one pane's buffer, in the frontend, over text that is already on screen. This
   * one asks the host and is about everything Tervin has stored, most of which belongs to
   * panes that are closed and days that are over.
   */
  universalSearchOpen: boolean;
  /** The Connections overlay: SSH hosts and tmux sessions. */
  connectionsOpen: boolean;
  /** The saved-commands overlay. */
  savedCommandsOpen: boolean;
  savedPromptsOpen: boolean;
  webPageOpen: boolean;
  /** The question about the window that keeps sign-ins (#1038), or why it did not open. */
  keptSignIns: { address: string; problem: string | null } | null;
  /** A file or a diff read on a host (spec 057), over the window as a local file is. In memory only. */
  hostText: { session: string; host: string; title: string; answer: api.HostReadAnswer; line: number | null } | null;
  /**
   * The panel listing this project's committed `.tervin/` directory.
   *
   * Opened deliberately, never on project open. A directory that arrives with `git
   * clone` is exactly the thing that must not put a dialog in front of someone before
   * they have decided to look at it; what happens on open is a sentence on the notice
   * rail saying it is there and that nothing in it is enabled.
   */
  workspaceDirOpen: boolean;
  /**
   * The panel listing the workflows this project committed, and running one.
   *
   * Opened deliberately, like the directory listing above and for the same reason: the
   * files it offers arrived with a clone. Nothing here can run until `.tervin/` has been
   * read and enabled — the host refuses to render a workflow's command lines until then
   * — so this panel with nothing enabled is a listing and a sentence saying why.
   */
  workflowsOpen: boolean;
  /**
   * Which workflow that panel should open on, or null for its list.
   *
   * The command palette names one by its own name, so the route in has to carry which
   * file was asked for. It is a request to *show* a workflow and never to run one: what
   * the panel does with it is exactly what clicking that row in the list does, which is
   * the picker rule — a palette row fills a pane or opens a surface, and consent to a
   * sequence of commands is given on the surface that shows the sequence.
   *
   * Cleared when the panel closes, and applied once per open: coming back to the list
   * from the workflow must not bounce straight back into it.
   */
  workflowFocus: string | null;
  /**
   * The panel holding this project's notebooks: prose with runnable commands in it.
   *
   * Opened deliberately, like the two above. Reading one is not gated — a document is a
   * document, and the markdown viewer opens any file in the project already — but a cell
   * of it becomes a line at a prompt only through the host's gate, so a notebook that
   * arrived with a clone can be read in full and run by nobody.
   */
  notebooksOpen: boolean;
  /** Which notebook that panel should open on, or null for its list. As above. */
  notebookFocus: string | null;
  /**
   * The file the panel is **showing**, or null when the panel is not open.
   *
   * Any readable file in the project, not only a document: `MarkdownView` renders the
   * markdown ones and draws the rest as their own text. The field kept the older name
   * when the panel widened because `App.tsx` mounts on it and `SpecsSurface` and
   * `Notebook` write it — renaming a field across four components is a second concern
   * in a diff about opening files, and a name is cheaper to explain than a rename is to
   * review. What it holds is a path.
   *
   * It used to be the whole answer, and it is now half of one: this is the *selection*
   * and {@link WorkspaceState.openFiles} is the set. Both meanings it already had
   * survive — null still means the panel is closed, which is what `overlayOpen` and
   * `App`'s mount both read, and a non-null path is still the one file on screen.
   */
  markdownFile: string | null;
  /** The line of that file it was opened at, from a search result, or null. */
  markdownLine: OpenLine | null;
  /**
   * Every file the panel has open, in the order they were opened.
   *
   * An array rather than a `Set`, because the order is the tab order and a set has none.
   * It holds `markdownFile` whenever that is non-null, and it is empty exactly when the
   * panel is closed — {@link WorkspaceState.setMarkdownFile} keeps both halves of that
   * true, so no code has to check for the states where they disagree.
   *
   * **Closing the panel clears it, and that is a decision rather than an oversight.** A
   * set that outlived the panel would be a list of "open" files with nothing on screen —
   * and the host watches what is open, so it would then be polling files nobody is
   * looking at, which is the narrowness `crates/tervin-app/src/open_files.rs` exists to
   * keep. Nothing is lost by it: an unsaved edit lives in `MarkdownView`'s `DRAFTS`, keyed
   * by path, and comes back with the file whenever it is opened again.
   *
   * Nothing bounds it here. What bounds it is a person opening files one at a time, and
   * the host refuses a watch past its own limit with a sentence rather than growing
   * silently.
   */
  openFiles: string[];
  /** The command-history overlay. */
  commandHistoryOpen: boolean;
  /** The box that asks a model endpoint for one command line from a description (#566). */
  describeCommandOpen: boolean;
  /** The `.command` file from Finder that is on screen, waiting for Run or Cancel (#985). */
  commandFile: api.CommandFile | null;
  /** The template whose questions are on screen; nothing of it is open yet (#982). */
  tabTemplate: LaunchConfiguration | null;
  /** The section or group of Settings a link asked for, until the page has shown it (#1003). */
  settingsPage: string | null;
  /** The directory jump overlay. */
  directoryJumpOpen: boolean;
  /**
   * The paste-history overlay.
   *
   * In `overlayOpen` below like the other pickers, and it has to be: it is a filter box
   * with a list under it, so a pane still holding the keyboard would mean what was typed
   * into the box reached the shell instead.
   */
  pasteHistoryOpen: boolean;
  /**
   * The command line the completion menu is open for, or null while it is closed.
   *
   * The subject rather than a boolean, and held here rather than in `App`, for the
   * reason `pendingClose` is: the chord that opens it arrives at the window key
   * handler, which has nothing but the store. It carries the line because the menu
   * answers a question about a *moment* — what was on the prompt's row when the key
   * was pressed. Re-reading the screen later would let a late-arriving byte change
   * the question between asking it and inserting the answer.
   *
   * In `overlayOpen` above like every other overlay, and this one has to be: the menu
   * takes Return, and a pane still holding the keyboard underneath would run the
   * half-typed command instead of completing it.
   */
  completionMenu: CompletionSubject | null;
  /**
   * The keyboard reference sheet.
   *
   * In `overlayOpen` above like every other overlay, and for the same reason: it has a
   * search field, and a pane still holding the keyboard under it would mean what was
   * typed into the field went to the shell instead.
   */
  referenceOpen: boolean;
  /** The first-run page, in `overlayOpen` for the reference sheet's reason. */
  welcomeOpen: boolean;
  /**
   * The agent-profile menu in the top bar.
   *
   * Held here rather than in `TopBar`, for the reason `pendingClose` is: ⇧⌘P opens
   * it, and `runAction` is called by the window key handler with nothing but the store.
   * While it was component state the chord opened Settings instead, on the Appearance
   * section, under a key cap drawn inside the menu it never opened.
   *
   * In `overlayOpen` below like the rest: a menu opened from the keyboard needs a
   * keyboard way out, and `overlay.close` is it.
   */
  profileMenuOpen: boolean;

  // terminal canvas
  tabs: Tab[];
  panes: Record<string, Pane>;
  activeTabId: string | null;
  /** The spaces in order, one with no tab left included, so undoing that brings its name back (#930). */
  spaces: Space[];
  /** The tab last in front in each space; `spaces.ts` keeps it. */
  fronts: Record<string, string>;
  /** Where each split of columns was last scrolled to, written once a scroll has come to rest (#1030). */
  columnViews: Record<string, ColumnView>;
  /**
   * A tab whose close is waiting on an answer, or null.
   *
   * Held here rather than in `App`'s own state because both routes to it are outside
   * React's tree: the ✕ in the strip and `runAction`, which the window key handler
   * calls with nothing but the store.
   */
  pendingClose: PendingClose | null;
  /** Answers whether a copy that holds a covered value is made (#981), while that is asked. */
  pendingCopy: ((yes: boolean) => void) | null;
  setPendingCopy: (answer: ((yes: boolean) => void) | null) => void;
  /** Tabs and panes closed in the last `REOPEN_WINDOW_MS`, newest first (#563). */
  recentlyClosed: ClosedArrangement[];
  /**
   * The panes a keystroke is fanned out to, or null when input goes only where it is
   * typed. Null at launch and after every restart — see {@link Broadcast}.
   */
  broadcast: Broadcast | null;

  // data
  /** As drawn: the person's own record with Ghostty's values over it. `ownAppearance` is theirs. */
  appearance: Appearance;
  /** What the person's Ghostty config gives, and what it is drawn over (#968). */
  ghostty: GhosttyState;
  /**
   * How much Tervin explains, as spec 19.4 defines it.
   *
   * Held beside `appearance` rather than inside it, and stored under its own settings
   * row for the same reason `customPalettes` is: the appearance record is stored again
   * on every font-size nudge, and this one is set once in Settings and then rarely.
   * {@link DEFAULT_DISCLOSURE} until `loadAppearance` has read the row, so a component
   * mounted before startup finishes draws the default rather than nothing.
   */
  disclosure: DisclosureLevel;
  /**
   * Palettes the user authored or imported, as the picker sees them.
   *
   * The registry in `design/themes.ts` is the copy that *resolves* an id, because the
   * two callers that colour a running terminal are both outside React. This is the same
   * list held where a component can re-render on it, kept in step by every writer going
   * through `saveCustomPalette` and `deleteCustomPalette`. Two copies of one list is a
   * cost; the alternative is a picker that does not repaint when a palette is saved.
   *
   * There is no equivalent for chromes. Two ship, neither is authorable, and a stored
   * third would be a product decision arriving through a settings row.
   */
  customPalettes: TerminalPalette[];
  /** The extensions installed (spec 058), in use or not, as the host last read them. */
  extensions: api.ExtensionRow[];
  /** The palettes of the ones in use. Kept in step by `setExtensions`, its one writer. */
  extensionPalettes: TerminalPalette[];
  /**
   * The terminal profiles in force, as `terminals.toml` says they are.
   *
   * A copy of the host's set rather than the authority: the host holds it, rewrites the
   * file, and replaces it when the file changes underneath, and everything here goes
   * through {@link saveTerminalProfiles} so the two cannot disagree. `null` until the
   * first read, which is what lets Settings tell "loading" from "you have none".
   */
  terminalProfiles: api.TerminalProfileConfig | null;
  /**
   * What the default profile opens, resolved by the host.
   *
   * Held resolved because a new pane is made synchronously — a keystroke, a split, a
   * `+` — and cannot wait on IPC. Re-resolved whenever the set is read or saved, which
   * is the only time it can change. `null` while nothing is loaded or no default is
   * set, and both mean the same thing to a new pane: open the login shell.
   */
  defaultTerminalLaunch: api.TerminalLaunch | null;
  /**
   * The saved pane arrangements, read from the workspace database.
   *
   * `null` until the first read, which is what lets the panel tell "loading" from "you
   * have none" — the same distinction {@link terminalProfiles} draws for the same
   * reason.
   */
  layouts: SavedLayouts | null;
  /**
   * What the operating system last said it was set to, or `null` if never asked.
   *
   * An observation and nothing more: it records what Tervin saw, not what Tervin did
   * about it. Whether the theme follows is `appearance.theme`'s decision, which is
   * what keeps a machine that cannot answer from being indistinguishable from one that
   * answered "dark".
   */
  systemAppearance: SystemAppearance | null;
  /** The language in force, which a choice comes to once its file is here. `lib/language` sets it. */
  spokenLanguage: string;
  environment: api.ShellEnvironment | null;
  /**
   * How many times a project switch has *begun* in this window.
   *
   * **`environment.project_root` says where the window thinks it is, and it is always the
   * later of the two answers.** The host moves first: `set_project_root` and
   * `follow_project_root` both write `state.project_root` inside the call, and a
   * `tervin://project` link is a report of a move the host has already made. The window
   * catches up afterwards, through `refreshEnvironment` or through {@link adoptProject}.
   * Between those two moments every surface is drawing one project's rows while a command
   * that writes would land on another's, and nothing readable from this store says so,
   * which is precisely the gap a surface comparing the root against its own snapshot
   * cannot see, because both values name the project being left.
   *
   * So this is the moment *before* the host is asked, counted rather than flagged: a
   * counter cannot be left stuck on by a switch that throws, and two switches in a row are
   * two changes rather than one edge a reader could miss. It is bumped by
   * {@link beginProjectSwitch} and never cleared.
   *
   * A switch the host refuses still bumps it, and that is right rather than a wart: the
   * window did not know the answer when it asked, and a surface that cleared and re-read
   * for a refusal has done one wasted read, where a surface that trusted the question
   * would have offered writes it could not honour.
   */
  projectSwitches: number;
  /**
   * The pane directory the project root was last decided from, or null before any.
   *
   * Bookkeeping for {@link followFocusedPane} and drawn by nothing: it is what makes a
   * *changed* directory the trigger rather than the act of focusing. Without it, clicking
   * back into the pane you were already in would put its directory to the host again and
   * undo an "Open a different project" chosen since. Written whether or not the root
   * moved, because what it records is the question that was asked — and the answer to it
   * cannot change until the directory does.
   *
   * One value for the window rather than one per pane, and that is the difference between
   * "where was the root decided from" and "what has each pane reported". Per pane, moving
   * focus back to a pane already asked about would skip the question and leave the root
   * describing the project of the pane just left, which is the disagreement spec 36
   * exists to remove.
   */
  followedCwd: string | null;
  /**
   * The sentence the rail is carrying about a root that moved under a running Thread,
   * or null when it is carrying none.
   *
   * Held rather than re-derived, because it has to be taken back by text: `clearNotice`
   * matches on the string, and the two directories this one names — where a Thread is
   * still working, and the root that replaced it — are both gone from the store as soon
   * as either moves again. The same bookkeeping {@link refreshWorkspaceDir} does against
   * the previous listing, for a claim whose inputs outlive it by less than it does.
   */
  rootMoveNotice: string | null;
  /**
   * What this project's committed `.tervin/` holds, or null before it has been read.
   *
   * Read on open and after the project changes, because it belongs to a directory. It
   * is data and not permission: nothing in Tervin runs anything from it, and the answer
   * recorded in `consent` is a record of what the user agreed to rather than a switch
   * anything is currently reading.
   */
  workspaceDir: api.WorkspaceDirectory | null;
  gitStatus: api.RepoStatus | null;
  /** How often git was read again. `gitStatus` stays null, and says nothing, outside a repository. */
  gitReads: number;
  blocks: api.BlockSummary[];
  blockFilter: api.BlockFilter;
  /**
   * What a Block's output parsed into, keyed by Block id, for the Blocks that reported
   * something. Filled by {@link readBlockDiagnostics} and never evicted while the window
   * lives — a Block is finished, so what it parsed into cannot change under the cache.
   *
   * A distillation of `api.Block` rather than the row itself: a full Block carries its
   * inline output, and holding a handful of those would put hundreds of kilobytes of
   * terminal text into React state, which is the one thing this store exists not to do.
   */
  blockDiagnostics: Record<string, BlockDiagnostics>;
  /** Each command's checkpoint, or why it has none, as this window heard it (spec 017). */
  blockCheckpoints: Record<string, api.BlockCheckpoint>;
  /**
   * Commands still running, keyed by Block id.
   *
   * Separate from `blocks` rather than merged into it, because the two have different
   * lifetimes and different truth conditions: `blocks` is a query result from SQLite and
   * every row in it is finished, while this is a live registry that only holds what a
   * mounted pane is still watching.
   */
  runningBlocks: Record<string, RunningBlock>;
  /**
   * Commands that finished while their pane was not on screen, keyed by pane id.
   *
   * The other half of backgrounding a command: a tab that only marks itself while the
   * work is in flight goes back to looking untouched the moment it finishes, so the only
   * way to learn the result is to return and look — which is the trip that backgrounding
   * it was supposed to save.
   *
   * One entry per pane, latest wins. The tab strip has a single marker per tab and the
   * newest result is the one that has not been read; a queue of them would be a list with
   * nowhere to render it.
   */
  finishedBlocks: Record<string, FinishedBlock>;
  /** Clipboard writes waiting on an answer, oldest first. */
  clipboardRequests: ClipboardRequest[];
  /**
   * Hosts whose clipboard writes were answered "always allow". Persisted.
   *
   * A list of named machines rather than a global switch, and that is the whole design:
   * a blanket allow would hand the clipboard to anything running anywhere, including
   * the remote host this sequence most often arrives from. Ticking a box about
   * `build-server-07` is a decision someone made about `build-server-07`.
   */
  clipboardAllowedHosts: string[];
  clipboardReads: ClipboardRead[];
  /** Hosts whose programs may ask to read the clipboard. Each request is still asked about. */
  clipboardReadHosts: string[];
  /**
   * The user's changes to the default keybindings, by action id. Persisted.
   *
   * Only the changes. A stored copy of the whole table would freeze whoever
   * customised one chord at the bindings that existed the day they did it, and would
   * do it without ever saying so; `mergeBindings` merges these over
   * `DEFAULT_BINDINGS` on every load instead.
   */
  keybindings: BindingOverrides;
  /**
   * The last changes to the ordinary settings, newest first (#926). Null until the stored
   * row has been read, and while it is null nothing is recorded: what a launch reads is not
   * a change, and a list started over an unread row would replace it.
   */
  settingsHistory: SettingChange[] | null;
  /**
   * Bindings the user authored whole — parameterized actions, two-chord sequences,
   * per-binding fall-through. Persisted.
   *
   * A separate list from `keybindings`, because an override is keyed by the stock
   * action it changes and these rows have no stock action to be keyed on: "Go to
   * tab 3" exists only because someone made it, and two of them are two rows.
   */
  customKeybindings: CustomBinding[];
  /**
   * The chords of a sequence pressed so far, waiting for the next, or null.
   *
   * In the store rather than in `App`'s handler state because the status rail has to
   * draw it: the prefix keystroke was consumed on the possibility of a sequence, and a
   * consumed keystroke that is not visibly held somewhere makes the next key mean
   * something else for no reason anyone can see — the same argument
   * `lib/scrollback.ts` makes about its pending `g`.
   */
  pendingKeyPrefix: string | null;
  /**
   * The action whose chord the settings editor is waiting for, or null.
   *
   * In the store rather than in the editor's own component state because the reader
   * that matters is `App`'s window handler, which has no route into a component: while
   * this is set, that handler declines every key before `Keymap.resolve` sees it.
   * Without that, recording ⌘T would open a pane — Settings is an overlay, and
   * `resolve` falls back to the global bindings from any context — so the editor could
   * not be used to record most of the chords it lists.
   */
  recordingBinding: string | null;
  agents: api.AgentsOverview | null;
  /** Null until discovery answers, and stays null if it never does. */
  agentsDiscovery: api.AgentsDiscovery | null;
  /**
   * What each runtime has sent that no adapter could classify.
   *
   * Null until the store has been asked, which is a different answer from the empty
   * array: "not counted yet" and "nothing was dropped" would otherwise draw the same
   * blank, and only one of them is a claim Tervin has earned.
   */
  agentsUnclassified: api.UnclassifiedRuntime[] | null;
  activeProfileId: string | null;
  /**
   * Whether [`activeProfileId`] was chosen by a person rather than defaulted to.
   *
   * The two are treated differently the moment discovery answers: a default naming a
   * runtime that is not installed is dropped, and a deliberate choice is kept so it can
   * fail with the binary named. Without this the store could not tell "Tervin picked the
   * only profile in the file" from "the user picked this one on purpose", and would have
   * to guess which of them to overrule.
   */
  profileChosenByUser: boolean;
  /** Empty string means "whatever the profile already selects", not an empty flag. */
  activeModel: string;
  activeEffort: string;
  activeMode: string;
  /**
   * A directory chosen for the next Thread, overriding the focused pane.
   *
   * Null means "follow the terminal", which is the default and the usual case.
   * Set when someone wants a Thread somewhere other than where they are standing,
   * which the pane's directory alone cannot express.
   */
  activeCwd: string | null;

  // tasks
  /**
   * Background work this session, newest first, as the host reports it.
   *
   * Not a Thread and not a Block: work Tervin started that outlives the keystroke
   * asking for it. The host's registry is the record — this is a mirror of it, read
   * once at mount and patched by `task://changed` — so nothing here invents, ages out
   * or completes a task on its own.
   *
   * Bounded by {@link MAX_MIRRORED_TASKS} for the same reason the registry behind it is
   * bounded, and never longer than it: a row past that is one the host has already
   * dropped, so nothing could ever correct it again.
   */
  tasks: api.BackgroundTask[];

  // threads
  threads: Record<string, ThreadView>;
  /**
   * Events for Threads this window has not been told about yet, keyed by Thread id.
   *
   * The window learns a Thread exists one IPC round trip after the host starts emitting
   * its events, so the first of them arrive with nowhere to go. They wait here and are
   * delivered by the registration that follows, which is what makes the timeline's
   * first rows the Thread's first rows rather than whichever ones lost a race.
   *
   * Bounded on both axes — {@link MAX_HELD_EVENTS_PER_THREAD} and
   * {@link MAX_HELD_THREADS} — because what fills it is a process this window does not
   * control, and what does not fit is reported rather than absorbed. An id in here is
   * not a Thread the workspace has: nothing else reads this map.
   */
  heldThreadEvents: Record<string, HeldThreadEvents>;
  /**
   * What each `cost.updated` added and when it said so, per Thread, oldest first.
   *
   * Deltas rather than totals, because the shape a sparkline draws is the *rate*: a
   * running total only ever climbs, so a line through it is the same line for an agent
   * that has stopped and one that is halfway through a large file.
   *
   * A Thread appears here only once a runtime has reported tokens. That is the whole of
   * the honesty claim the top bar's sparkline rests on: a Claude Code hook reports none, a
   * runtime may report money without tokens, and neither of those is a series of zeroes.
   * An absent key is *nothing was reported*, and the interface draws no line for it.
   *
   * Written by {@link WorkspaceState.appendThreadEvent} and read by the top bar and by the
   * Threads column. Not derived from `threads[id].events` at render time, although it could
   * be: the events are appended to on every message, so a reader deriving the series would
   * walk a Thread's whole timeline on each frame of output.
   *
   * **One array of pairs rather than two arrays read by index**, which is handover H-C of
   * the terminal redesign. The stamp arrived in a second map of the same keys, the same
   * lengths and the same bound, kept in step by hand in two places — the append below and
   * the pruning in `forgetThread` — because the top bar's reader belonged to another task
   * at the time and could not change shape in the same commit. Nothing was ever read apart,
   * and a pairing an invariant has to maintain is one a type can hold instead.
   */
  costPoints: Record<string, CostPoint[]>;
  activeThreadId: string | null;
  /**
   * Prompts Tervin is holding, per Thread, because the runtime would refuse them.
   *
   * ACP, Codex and the local endpoint all report `concurrent_turns: unsupported` and
   * all three refuse a second prompt outright — a compare-and-swap in `send_input`, so
   * the refusal arrives as a protocol error rather than as a queue. That left the
   * composer two honest options, a dead Send button or that error, and this is the
   * third: Tervin holds the prompt itself and sends it when the turn ends.
   *
   * **Tervin's queue, not the runtime's.** Every sentence about an entry here has to
   * say so, because cancelling one is possible precisely and only while the runtime
   * has never been told about it.
   *
   * A list per Thread rather than one slot: a second prompt typed while the first is
   * held has to go somewhere other than over the top of it, and dropping it silently is
   * the bug this exists to fix. Never populated for a runtime that accepts a mid-turn
   * prompt — Claude does, and there the prompt really does go through.
   */
  queuedPrompts: Record<string, QueuedPrompt[]>;

  /**
   * What is typed into each Thread's composer and not yet sent, keyed by Thread id.
   *
   * Here rather than inside `ThreadPanel` because that panel is mounted only while the
   * Agents surface is on screen — `App` renders it conditionally, unlike the terminal —
   * so a draft in component state is destroyed by looking anywhere else and coming back.
   * A prepared handoff is what made that visible: it is a whole Thread's work summarised
   * into a briefing the user is meant to read and edit, and switching surface to find out
   * where it had gone was what deleted it.
   *
   * Keyed the way {@link queuedPrompts} is, so a reply half-written to one agent is not
   * overwritten by typing to another. {@link NEW_THREAD_DRAFT} holds the composer's text
   * from before there is a Thread to key it to.
   */
  composerDrafts: Record<string, string>;
  /**
   * The handoff window that is open, with the text as edited, or null.
   *
   * In the store for the reason drafts are: Agents unmounts when another surface is chosen,
   * and a packet someone is reading and editing must not be destroyed by looking elsewhere.
   * One at a time, keyed by the Thread it came from so the window reopens on that Thread's
   * panel and nowhere else.
   */
  handoffWindow: HandoffWindow | null;

  // rules
  pendingApprovals: api.ApprovalRequest[];
  /**
   * The request the user moved out of the modal sheet, to be answered where it lands.
   *
   * Not a decision and not a dismissal: the request stays pending, the action stays
   * blocked, and the agent goes on waiting. It records only *that* the question was
   * moved; {@link deferralTarget} decides where to — the inspector's permission card,
   * or the queue on Agents. Either way this is what stops that card and that queue from
   * being controls nobody can click: the sheet covers the whole window, so two answering
   * surfaces cannot both be on screen.
   *
   * Deliberately not persisted, and deliberately never cleared: `approvalSheetOpen`
   * derives visibility from it every render, so an id that stops matching a pending
   * request stops meaning anything on its own.
   */
  deferredApprovalId: string | null;
  /**
   * How the host answered the last permission request that was resolved here.
   *
   * One entry rather than a log, because the only thing that reads it is a caller
   * waiting on a request it raised itself: it subscribes before the question can be
   * answered and every `set` reaches every subscriber, so no answer can pass unseen
   * while a run is waiting. A list would need a bound and would outlive its reader.
   *
   * `result` is the host's own word, passed through unrecognised values and all — see
   * {@link ApprovalAnswer}.
   */
  lastApprovalAnswer: ApprovalAnswer | null;
  /** Goes up with each rule an approval adds, for Settings to read its list again. */
  rulesAdded: number;
  /**
   * The multi-step sequence being run in a pane, or the last one that ran.
   *
   * Written by `steprunner.ts` through its `report` port, once per step transition —
   * never per frame, and never per byte of output. What a step *printed* is the
   * pane's, and afterwards the Block's; this is only the sequence's own progress.
   *
   * **Exactly three surfaces start one**, and all three are `.tervin/`: the Workflows
   * review screen, a notebook cell, and the Tasks surface's step detail. One slot rather
   * than a map is why all of them refuse a second run while one is in flight, naming the
   * run in the way — with a map, two sequences would report here at once and every
   * sentence about either would be about whichever reported last.
   */
  stepRun: StepRun | null;

  /**
   * How each `.tervin/` sequence last went, keyed by `originKey`.
   *
   * The durable half of {@link stepRun}, which holds one run and forgets it the moment
   * the next one starts. Spec 21.4's list row needs the outcome of the *last* run beside
   * a name it has not run today, and this is the only thing that has it.
   *
   * A sequence absent from this table has not been run from Tervin. That is a narrower
   * claim than "has never run", and `describeLastRun` says the narrow one — see
   * `runrecord.ts`.
   */
  workflowRuns: Record<string, LastRun>;

  /**
   * A handoff briefing on its way to the composer, if one was prepared.
   *
   * A handover and not where the briefing lives: `ThreadPanel` moves it into
   * {@link composerDrafts} and clears this on the same render, so what survives looking
   * at another surface is the draft. Cleared on arrival rather than when the prompt is
   * sent, because a slot that outlived the composer's copy would put the original
   * briefing back over the user's edits the next time the panel mounted.
   */
  pendingHandoff: string | null;

  /**
   * What the briefing sitting in the composer is, beside the words of it.
   *
   * The record half of a handoff, and it exists because the sentence that used to carry
   * it was a notice. A notice is read once and dismissed; the briefing it described stays
   * in the box for as long as it takes to pick an agent and read a hundred lines — so the
   * one fact worth knowing before sending, *that a previous agent was already stopped
   * doing this*, was on screen for a moment and then gone. This is the same fact with the
   * lifetime of the thing it is about.
   *
   * Everything here was answered by `handoff.rs` and is copied across unchanged. Nothing
   * in it is re-derived from the text: the user may edit every word of the briefing, and
   * counts recomputed from an edited document would be a claim about the *record* made
   * from a document that no longer describes it. {@link PreparedHandoff.prompt} is what
   * makes an edit visible instead — the briefing exactly as it was prepared, compared
   * against the draft rather than replacing it.
   */
  preparedHandoff: PreparedHandoff | null;

  /**
   * Where a jump between a Thread and its pane came from, or null when none was taken.
   *
   * One slot, because there is one jump: the two routes are each other's inverse, and a
   * stack of them would let a reader walk back through a history nothing on screen ever
   * showed. Cleared by {@link WorkspaceActions.setSurface}, so a way back is offered only
   * while the surface it leads away from is the one the jump landed on — a "Back to the
   * pane" control still sitting there after four other surfaces is furniture, not a
   * route.
   */
  returnPlace: ReturnPlace | null;

  /**
   * Context the user has picked but not yet sent.
   *
   * Held here rather than sent immediately, so nothing leaves the machine until
   * the prompt is actually submitted.
   */
  stagedAttachments: Record<string, unknown>[];
  /** The same for each conversation in a pane, by its Thread: two can be on screen at once (#1029). */
  paneAttachments: Record<string, Record<string, unknown>[]>;

  connections: api.Connections | null;

  notices: string[];
  /**
   * Whether the Deck's history has been read back yet.
   *
   * Three answers, because "none" and "not asked" and "could not read" are different
   * things and only the first is news. The empty state used to say "No agent Threads
   * yet" whatever the truth was.
   */
  threadsLoaded: "pending" | "loaded" | "failed";

  /**
   * When each trigger last matched, by trigger id, in epoch milliseconds.
   *
   * **This window's record and nothing older.** Nothing on disk has it: `trigger.rs`
   * counts `fired_in_window` to hold a flood of matches down to a thousand a second per
   * pane and keeps no timestamp at all, so there is no stored "last fired" to read. The
   * renderer does see every match, so this is what it saw — and the Tasks surface says
   * "in this window" in as many words rather than drawing a time that looks like it
   * survived a restart.
   *
   * Written through `recordTriggerFire`, which is what keeps a trigger matching every
   * line of a build from being a store write — and a workspace re-render — per line.
   * Never persisted: a record of when something happened in a window that has closed is
   * not the same claim, and this one is small enough that inventing the larger claim to
   * carry it would be the tail wagging the dog.
   */
  triggerFires: Record<string, number>;

  /**
   * What this window has seen happen, oldest first, for the Debug surface's log tab.
   *
   * Not a second copy of anything: an event is appended to its Thread, a pane exit is
   * one grey line in an xterm buffer, and neither is anywhere a reader can put the two
   * beside each other. This is that one place, and it is the only state here that is
   * written by two subscriptions in two different files — `thread://event` in `App.tsx`
   * and `pane://exited` in `TerminalPane`, which is where the backend's pane id can be
   * matched.
   *
   * Bounded by `MAX_LOG_LINES`, which is safe here in a way the tasks mirror's bound is
   * not free: the events are on disk and their raw payloads are still reachable by
   * pointer, so an evicted line costs a position in a list rather than a fact. Not
   * persisted, and not restored — it describes this run of this window.
   */
  logLines: LogLine[];

  /**
   * How many lines have ever been appended, which is not `logLines.length`.
   *
   * The ring evicts as it appends, so from the two-thousandth line onwards the array's
   * length is a constant and stops being a signal that anything happened. The Debug log
   * needs one: it re-pins a reader who is at the live end and counts what arrived while
   * they were held above it, and both of those went silent at saturation — the newest
   * lines landed below the viewport with no strip offering a way back. Monotonic and
   * never reset, so it is a clock rather than a measurement of the ring.
   */
  logAppended: number;

  /**
   * Error lines that have arrived since Debug was last on screen.
   *
   * The nav badge, and nothing else reads it. A count rather than an index into
   * {@link logLines}, because that ring evicts its oldest line and an index into it
   * would start pointing at the wrong place after the two-thousandth line — the badge
   * would then either miss errors or re-report them, and both are the interface being
   * wrong about a number nobody can check.
   *
   * Incremented in `noteLogLine` only while Debug is *not* the surface, so it counts
   * what happened while the reader was somewhere else rather than what is already in
   * front of them, and cleared in `setSurface` on arrival — the same door the bell and
   * the finished-Block markers are answered at.
   */
  unseenLogErrors: number;

  /**
   * The newest notification post that failed, from `notification://delivery` (spec 015),
   * until a later post succeeds or Settings is opened. A send the person switched on that
   * did not arrive is a problem they would otherwise never see.
   */
  failedDelivery: api.Delivery | null;

  /**
   * Notices the user has already dismissed, so the backend's list cannot re-deliver one.
   *
   * `commands::environment` returns everything Tervin has decided is worth saying this
   * run, and it keeps returning it — the list is a record, not a queue, so that someone
   * who opens the panel later still reads why a config file failed to parse. Dismissal
   * is the user saying they have read one, and it happens here; without this the next
   * `refreshEnvironment` would see a sentence missing from `notices` and put it back.
   *
   * That was invisible while every backend notice described something that had gone
   * wrong once. The completion degradation is the first that is permanently true — a
   * nushell user has it on every call — so dismissing it and then pressing **Install**
   * on a shell-integration row brought it straight back, and would have done for the
   * rest of the session.
   *
   * Kept apart from `notices` rather than tombstoned inside it, so the rail renders the
   * list it is given. Bounded by the number of distinct sentences Tervin can produce,
   * which is small and does not grow with use.
   */
  dismissedNotices: string[];
}

/**
 * How many events the window holds for a Thread it has not been told about yet.
 *
 * There is a race in front of every Thread this window starts, and it is structural
 * rather than occasional. `thread_start` spawns the task that emits `thread://event`
 * immediately after `runtime.launch()` returns, and that is *before* its own response
 * has been serialised — so a Thread's opening events are already crossing to the webview
 * while the call that will register the Thread is still returning. Everything that wins
 * that race arrives for a Thread this window cannot name yet, and used to be discarded
 * where it landed.
 *
 * 256 is two orders of magnitude past what the window is behind by. The gap is one IPC
 * round trip, and an agent's opening burst inside it is single figures — eight events was
 * the whole of a permission-gate turn, request and hold included. So reaching this bound
 * does not mean a fast agent: it means a Thread that is never going to be registered
 * here, and the count is then the useful fact rather than the events.
 *
 * What does not fit is the **newest**, which is the opposite of the usual choice and is
 * the entire point. The events this exists to save are the first ones — `thread.started`,
 * `user.prompted`, a command proposed before anyone could see it — so evicting the oldest
 * to make room would discard exactly what the race takes. Past the bound the loss is
 * counted and said out loud when the Thread arrives; see {@link HeldThreadEvents.overCap}.
 */
export const MAX_HELD_EVENTS_PER_THREAD = 256;

/**
 * How many unregistered Threads may be held at once.
 *
 * One entry appears per Thread whose events beat its registration and leaves the moment
 * that registration lands, which for both producers in this build is the next round trip
 * — the observed-pane path emits `thread://observed` before its events and so never
 * makes an entry at all. Eight is well past the number of Threads that can be starting
 * simultaneously in one window, and the bound exists for the entry that never leaves:
 * `app.emit` reaches every window, so a Thread started in one and registered in none of
 * the others would otherwise accumulate a bucket for the life of the session.
 *
 * The oldest goes, for `trigger_capture.rs`'s reason one level up — it is the entry least
 * likely to have a destination left. Unlike the per-Thread cap this loss cannot be
 * reported against a Thread, because there is no Thread here to report it against, so it
 * is said on the rail as it happens. The sentence names the bound and not a count, so the
 * rail's own de-duplication collapses a run of them into the one row that is true.
 */
export const MAX_HELD_THREADS = 8;

/**
 * What arrived for a Thread before this window knew the Thread existed.
 *
 * Delivered whole by the next `upsertThread` or `observeThread` for that id, which is the
 * moment the window has somewhere to put it. Nothing in here is drawn, counted or
 * announced while it waits: an event held is not an event the window has, and a Deck
 * built partly out of this map would be listing sessions from a record nothing has
 * claimed.
 */
export interface HeldThreadEvents {
  /** In arrival order, capped at {@link MAX_HELD_EVENTS_PER_THREAD}. */
  events: api.TervinEvent[];
  /** Events past that cap, counted rather than dropped in silence. */
  overCap: number;
  /**
   * The last state announced for this Thread before it was registered, if there was one.
   *
   * `thread://state` is dropped for an unknown Thread by the same guard the events hit,
   * and its loss is the one that does not merely leave a gap. A Thread that starts and
   * fails inside the race window is registered as `starting` by the response that
   * created it and then never hears another state — so the Deck shows it working, in a
   * directory nothing is running in, for the rest of the session.
   */
  state: api.ThreadState | null;
}

/** A Thread as the UI holds it: identity, live state, and its timeline. */
export interface ThreadView {
  id: string;
  profileId: string;
  runtimeId: string;
  title: string;
  state: api.ThreadState;
  events: api.TervinEvent[];
  capabilities: api.Capabilities | null;
  permissions: api.PermissionState | null;
  info: api.ThreadInfo | null;
  /**
   * The Role a board launch started this Thread under, as it was then, or null.
   *
   * The host's record (`Thread.role`, spec 005), copied from `thread://launched` and from
   * `threads_recent`, so a window that did not launch the Thread draws it too. Ruling R5: a
   * Thread started by typing in the composer has none, null is the ordinary answer, and the
   * surfaces draw the absence rather than a fifth role meaning "we could not say". `glyph`
   * is null for a Role written before glyphs were kept: its name and no tile.
   *
   * Optional rather than required, deliberately: every `ThreadView` in the tree is built
   * by a literal, and a required field would make a Thread with no role unwritable
   * instead of merely unlabelled.
   */
  role?: api.ThreadRole | null;
  /** The runtime's product name (`Claude Code`) where the host sent one with the Thread. */
  displayName?: string;
  /**
   * The pane this Thread is being observed in, for a session the user started
   * themselves rather than one Tervin launched.
   *
   * Present means read-only: Tervin has no channel to a process it did not spawn, so
   * it cannot send a prompt, answer a permission request, or cancel a turn. The
   * composer is hidden rather than shown and silently doing nothing.
   */
  paneId?: string | null;
  /**
   * The pane *in this window* that session is running in, when this window has one.
   *
   * Not a duplicate of {@link ThreadView.paneId}, and the difference is why the route
   * from a Thread to its terminal never worked: `pane_id` on the wire is the id
   * `pty_spawn` generated for a session, and `tabs` are keyed by the ids `makePane`
   * generated in this window. `ObservedNotice` looked its pane up by the first in a tree
   * holding only the second, found nothing, and drew no button at all — a route that
   * silently was not there rather than one that went somewhere wrong.
   *
   * Resolved once, where both ids are known: `App.tsx` translates through
   * `paneIdForBackendPane` as the observation arrives. Null is honest and expected — a
   * Thread read back from the database, or one whose pane this window never held — and
   * every surface treats it as "there is no pane here to show" rather than guessing at
   * one.
   */
  windowPaneId?: string | null;
  /**
   * The agent's own session id, for a session observed in a pane: what `claude --resume`
   * takes. Kept so a session snapshot can name it on the pane it ran in (spec 055).
   */
  resumeId?: string | null;
  /**
   * Set when this row is the memory of a Thread rather than a Thread.
   *
   * A restarted window cannot re-attach to an agent process that died with the window
   * before it, and it must not pretend otherwise — so this row can be read and cannot be
   * continued, and it says which. Present means "this did not survive a restart";
   * absent means the ordinary case, including a Thread that failed on its own account.
   */
  /**
   * Set on a row read back from the database rather than one this window started.
   *
   * Its `events` are empty until somebody opens it — see `loadThreadEvents`. Loading
   * every Thread's timeline at launch would put the whole history in memory for rows
   * most of which are never looked at.
   */
  storedOnly?: boolean;
  /**
   * Set by a read of the stored events: true where its tool calls and file reads were too many
   * to hold, so a view drawing them has to say the oldest are missing. Every other kind a view
   * derives from is here whatever its age.
   */
  eventsCut?: boolean;
  /** How many earlier events are not in `events`, heartbeats aside. Absent is none. */
  eventsOmitted?: number;
  /** The event the newest of those came just before: the cursor for asking for them. */
  eventsBefore?: string | null;
  /** How many stored rows the read could not decode. */
  eventsUnreadable?: number;
  /**
   * Whether this Thread ever proposed a plan, as the event store answered.
   *
   * Only set on a row read back from disk, where the events are not loaded and the
   * question cannot be asked of them. A live Thread's events are right there.
   */
  hasPlan?: boolean;
  /**
   * Whether a person can resume this stored row with its runtime's own resume, and if not,
   * why, in a sentence. Only on a row read back from disk; the host checks again on the press.
   */
  resumable?: { can: true } | { can: false; why: string };
  /** What the host said of an agent kept past a quit that this window does not have (#911). */
  kept?: api.HeldThread;
  /** Announced as live over a stored row nobody had read, so its earlier events are on disk. */
  olderUnread?: boolean;
  /** The Thread this one was forked from, from the host's record (`Thread.lineage.parent`). */
  parentId?: string | null;
  /** Whether a Task holds it, with or without a Role. */
  onTask?: boolean;
  /** On a stored row: whether its record says its session can be copied. The host checks again. */
  canFork?: boolean;
  interruptedByRestart?: {
    /** The state it was in when the window closed, recorded verbatim. */
    wasDoing: string;
    /** Where it was working, which is what decides whether to start again. */
    cwd: string;
  };
  /**
   * Where this Thread's edits land: its own worktree, or the project's tree.
   *
   * Taken from the start response and kept beside `capabilities` and `permissions`,
   * which arrive the same way and have the same lifetime. Absent — rather than a
   * guess — for a Thread Tervin did not start in this session: a session observed in
   * a pane has no placement, and neither does one from before a restart, and the
   * surfaces say nothing about a checkout nobody watched being made.
   */
  placement?: api.ThreadPlacement | null;
  /**
   * The worktree a stop from this window kept because it held uncommitted work (#360).
   * Another stop retries its cleanup, and once the session has ended Kill no longer
   * offers one.
   */
  keptWorktree?: string;
}

/**
 * A briefing in the composer, and the record it was built from.
 *
 * Written once, by `Hand off`, and never recomputed. See
 * {@link WorkspaceState.preparedHandoff} for why the two halves are kept apart.
 */
export interface PreparedHandoff {
  /** The Thread it came out of. Kept because `prepareHandoff` deselects that Thread. */
  fromThreadId: string;
  /** That Thread's title, so the strip can name it after it is no longer selected. */
  fromTitle: string;
  /** `handoff.rs::describe`'s own sentence — `carries 4 files, 12 commands`. */
  summary: string;
  /** The bundle as the backend built it, for the counts and the carried refusals. */
  bundle: api.ContextBundle;
  /**
   * The briefing exactly as it was prepared.
   *
   * Compared against the draft to say whether it has been edited, and never written back
   * over it: a handoff lands in a composer *so that* it can be changed, and a slot that
   * restored the original would be the defect `pendingHandoff` was already fixed for.
   */
  prompt: string;
}

/** An open handoff window: the host's packet, where it came from, and the text as edited. */
export interface HandoffWindow {
  handoff: api.HandoffResponse;
  from: { id: string; title: string };
  text: string;
  /** The ask as typed. The packet is built again with it, so the box holds what goes. */
  ask: string;
  /** Whether the person wrote the ask. One they did not is proposed again by the host. */
  askOwn: boolean;
  /** The person's own left-out lines as typed; the host puts the steps it found in flight first. */
  leftOut: string;
  /** What the packet on screen was built with: until the fields match it, the press waits. */
  builtWith: { ask: string; leftOut: string };
  /** The destination chosen, as a select row id: `profile:<id>` or `thread:<id>`. */
  target: string | null;
  /**
   * The destination's name as it was when the send began, shown while it returns. Captured
   * rather than looked up, because a running Thread can stop taking prompts mid-send and leave
   * the list, and the line must still name where the packet went.
   */
  sendingTo?: string | null;
  /**
   * True while a send is returning. The box and the destination are locked meanwhile; the
   * window can still be closed, and the send's answer then arrives as a notice.
   */
  sending: boolean;
  /**
   * A failed rebuild leaves the packet intact, but a failed send can use it up. `rebuild` marks
   * the first kind: it is about the fields as they were asked with, so changing one clears it.
   */
  problem: { message: string; packetGone: boolean; rebuild?: boolean } | null;
}

/**
 * Somewhere the user was, kept so that one jump can be undone by one press.
 *
 * A Thread and the pane it runs in are two surfaces apart, and the cost of crossing
 * between them was never the crossing — it was arriving and having to rebuild where you
 * had been: which Thread was open, which tab, which pane. All four are here, and the way
 * back restores all four.
 */
export interface ReturnPlace {
  surface: Surface;
  /** The Thread that was open, or null for none. Not "the newest" on the way back. */
  threadId: string | null;
  tabId: string | null;
  paneId: string | null;
  /**
   * What the control offering the way back says, written when the jump was taken.
   *
   * Written then rather than derived on render, because by the time it is drawn the
   * subject may be gone — a pane closed, a Thread forgotten — and a label derived from a
   * missing record would either read as an empty phrase or claim the wrong destination.
   */
  label: string;
}

/** One prompt Tervin is holding until the Thread's current turn ends. */
export interface QueuedPrompt {
  /**
   * Identity, so the cancel control names an entry rather than a position.
   *
   * The release takes from the head while the list is on screen, so a control keyed on
   * index would cancel whichever prompt had moved into that slot.
   */
  id: string;
  /** Exactly the text that will be sent — already trimmed, never re-derived. */
  text: string;
  /**
   * What this prompt carries, resolved when it was held rather than when it is sent.
   *
   * `stagedAttachments` is cleared as the prompt is held, so staging a different file
   * during the turn cannot change what a prompt held before it sends. The alternative —
   * reading the staging area at release time — would attach one prompt's context to
   * another's text, which is the honesty rule failing in the direction that leaks.
   */
  attachments: Record<string, unknown>[];
  /**
   * Why it did not go, where it was tried or its session ended first. It then waits for the
   * person, and so does everything held behind it: no poll sends it again (#1047).
   */
  unsent?: string;
}

/**
 * The `composerDrafts` key used before any Thread exists.
 *
 * The empty string, which no Thread id can collide with — every id comes from the host
 * and none is empty. A separate field would be a second place to read the composer's
 * text from, and the composer would then have to decide which of the two it was showing
 * on the render where a Thread starts.
 */
export const NEW_THREAD_DRAFT = "";

interface WorkspaceActions {
  setSurface: (surface: Surface) => void;
  setListColumnWidth: (width: number) => void;
  /** Show or hide zone 4, the context inspector. Persisted. */
  setInspectorOpen: (open: boolean) => void;
  /** Draw the sidebar at 256 with its labels, or at 64 with its icons. Persisted. */
  setRailExpanded: (expanded: boolean) => void;
  /** Open or close the Terminal surface's Threads column, or its graph dock. */
  setTerminalColumn: (column: "threads" | "dock", open: boolean) => void;
  setRepositoryColumn: (open: boolean) => void;
  setAgentsPanel: (open: boolean) => void;
  setAgentsPanelForceClosed: (forced: boolean) => void;
  /**
   * Go to something that is waiting on you, without answering it: the pane its Thread
   * sits in, the plan review for a plan, and otherwise Agents, where it is answered.
   * One route, so the sidebar's slot and the palette's rows cannot go to different places.
   */
  showWaiting: (item: WaitingItem) => void;
  /**
   * Show Board on its tasks or on its specs.
   *
   * In the store rather than in `useBoard`, because three routes outside Board open the
   * specs: a waiting plan in the sidebar, the Agents surface's plan link and the palette.
   */
  showBoard: (view: BoardView) => void;
  /** Show the Specs view on one Spec: the link on a Board card. */
  showSpec: (specId: string) => void;
  /** Said by the Specs view once it has selected the Spec a card asked for. */
  specShown: () => void;
  /** Show Diagnostics at its Requests group. */
  showRequests: () => void;
  requestsShown: () => void;
  /** Show the Board with New task open and filled in. Files nothing. */
  showNewTask: (from: NewTaskFrom) => void;
  newTaskShown: () => void;
  /** Show History on one of its three views, for the routes that used to name a surface. */
  showHistory: (view: HistoryView) => void;
  /** Show the Runs view on one Run. */
  showRun: (runId: string) => void;
  /** Open History on one Block: its command searched for and the Block selected. */
  showBlock: (block: { id: string; command: string }) => void;
  /** Said by the Runs view once it has selected the Run it was asked for. */
  runShown: () => void;
  /** Show Review on one of its views, on one checkout and file where they are named. */
  showReview: (view: ReviewView, at?: ReviewAt) => void;
  noteCheckpoint: (checkpoint: api.BlockCheckpoint) => void;
  /** A Thread's copy of the repo was removed, and its checkpoints with it. */
  dropCheckpoints: (threadId: string) => void;
  /**
   * Show the Graph surface on one of its views: the Terminal's preview opens it on the
   * agents rather than wherever it was left.
   */
  showGraph: (view: GraphSurfaceView) => void;
  /** Replay one Thread's recorded events on the Graph's Trace view; sends nothing anywhere. */
  replayThread: (threadId: string) => void;
  /** The playhead is back on the present: every Thread is on the track again. */
  endReplay: () => void;
  /**
   * Keep a code map, if it answers the press that asked for it: the generation the press
   * captured is still the store's and the map names the root the press captured. Otherwise
   * nothing is kept and nothing is said, because nobody is waiting for it any more.
   */
  keepCodeMap: (map: api.CodeMap, asked: { root: string; generation: number }) => void;
  /** Draw a map already held. */
  showCodeMap: (source: api.CodeMapSource) => void;
  /** Change the Agents view's view, which shuts its inspector. */
  setFleetView: (view: FleetView) => void;
  /** Open the inspector on a node, or shut it with null. */
  setFleetSelection: (id: string | null) => void;
  /** Agents can clear the filter with null without a trip back to the Graph. */
  setAgentsRoleFilter: (filter: { id: string; name: string } | null) => void;
  /**
   * Tell the store the window is, or is no longer, too narrow to draw zone 4.
   *
   * Written by `App`'s resize listener from `inspectorMinWidth`, and by nothing else —
   * it is an observation about the window against the layout in it, rather than a
   * control anybody presses. The threshold moves with the terminal font size, the file
   * explorer and a vertical tab strip, so the listener re-runs when any of those change
   * and not only on a `resize`. Never persisted, and it never touches `inspectorOpen`.
   */
  setInspectorForceClosed: (forced: boolean) => void;
  /**
   * What `⌘B` does, wherever it is pressed from.
   *
   * Here rather than in `runAction` because the palette offers the same thing, and a
   * refusal that only the chord knew about would be a row in the palette that quietly
   * did nothing on one surface. The store decides and the store says why, which is the
   * shape `toggleBroadcast` already has.
   */
  toggleInspector: () => void;
  /**
   * Put the workspace into a layout mode: its surface, and its inspector state.
   *
   * In the store rather than in the palette row it is pressed from, for the reason
   * `toggleInspector` is: a second caller — a chord, or spec 21 adding Debug Bench —
   * has to arrange the same two zones the same way rather than compose its own version
   * of a mode two files away.
   */
  applyLayoutMode: (mode: LayoutMode) => void;
  /** Freeze the inspector on a Thread, or follow the focus again with null. */
  setInspectorPin: (threadId: string | null) => void;
  /**
   * Move a pending request out of the modal sheet and into whichever surface
   * {@link deferralTarget} names, or bring it back to the sheet with null. Neither is a
   * decision: the request stays pending.
   */
  deferApproval: (requestId: string | null) => void;
  /** Select a changed file on the Review surface, from anywhere. */
  setReviewFile: (path: string | null) => void;
  setHistoryHost: (host: string | null) => void;
  /**
   * Select the Block whose detail the inspector shows, or clear it with null.
   *
   * The list writes it, the panel reads it, and nothing else touches it. Whether the
   * panel is the place the detail is drawn at all is {@link historyDetailPlace}'s
   * answer and not this one's: the selection is still worth keeping while the detail
   * falls back into the list, because widening the window or pressing `⌘B` should show
   * the row already chosen rather than an empty panel.
   */
  setHistoryBlock: (blockId: string | null) => void;
  setPalette: (open: boolean) => void;
  /** Open the rename field on one pane's header, or close whichever one is open. */
  setRenamingPane: (paneId: string | null) => void;
  setSearch: (open: boolean) => void;
  setUniversalSearch: (open: boolean) => void;
  setConnections: (open: boolean) => void;
  setSavedCommands: (open: boolean) => void;
  setSavedPrompts: (open: boolean) => void;
  setWebPage: (open: boolean) => void;
  setWorkspaceDirOpen: (open: boolean) => void;
  /**
   * Open or close the workflows panel, optionally on one named workflow.
   *
   * One setter rather than two routes to the same panel: a second "open at" function
   * would be a second answer to what opening it means, and the difference between them
   * is one argument. `focus` is the path relative to `.tervin/` — the id every workflow
   * command already takes — and it goes with the panel when it closes.
   */
  setWorkflowsOpen: (open: boolean, focus?: string | null) => void;
  /** The same, for notebooks: open the panel, optionally on one named document. */
  setNotebooksOpen: (open: boolean, focus?: string | null) => void;
  /**
   * Open a file in the panel and show it, or close the panel with `null`.
   *
   * One call for both because every caller already had one: the explorer's Open, a
   * plan's proposed document, a notebook, and a link inside another document all say
   * *put this on screen*, and none of them should have to know whether it is already in
   * the set. A path that is already open is selected rather than added twice, so
   * following a link back to a file leaves the tabs where they were.
   */
  setMarkdownFile: (path: string | null, line?: number) => void;
  /**
   * Close one file, leaving the others open.
   *
   * The selection moves to the neighbour on the left, or to the right where the closed
   * file was first — the same rule a browser and a terminal both use, and the one that
   * keeps a press of the same close control walking through the tabs rather than
   * jumping. Closing the last one closes the panel.
   */
  closeFile: (path: string) => void;
  setCommandHistory: (open: boolean) => void;
  setDescribeCommand: (open: boolean) => void;
  setDirectoryJump: (open: boolean) => void;
  setPasteHistory: (open: boolean) => void;
  /** Open the completion menu on a command line, or close it with null. */
  setCompletionMenu: (subject: CompletionSubject | null) => void;
  setReference: (open: boolean) => void;
  setWelcome: (open: boolean) => void;
  setProfileMenu: (open: boolean) => void;

  addPane: (pane: Pane, tabId?: string) => void;
  /**
   * Open the workspace's first pane, once.
   *
   * Idempotent by construction. A component-level guard cannot be trusted for
   * this: a ref resets whenever the component remounts, and a state flag has not
   * flushed when StrictMode re-runs the effect. The invariant — "a fresh workspace
   * has exactly one pane" — belongs where it cannot be bypassed.
   */
  ensureFirstPane: (pane: Pane) => void;
  /**
   * Write the current layout and each pane's recent output to the local database.
   *
   * Takes the serialiser rather than importing it, so this module never depends on the
   * terminal component that depends on it. `onSaved` is called for each pane whose output
   * the host has answered that it saved.
   */
  saveSession: (
    serialisePane: (paneId: string) => string | null,
    onSaved?: (paneId: string) => void,
  ) => Promise<void>;
  /**
   * Delete the saved layout and every pane's saved output, and say what the host answered.
   *
   * For the moment *Reopen last session* is switched off. Does nothing if it is back on by
   * the time the saves already on their way have finished.
   */
  forgetSession: () => Promise<void>;
  /**
   * Whether startup has got as far as deciding what panes this window holds.
   *
   * False from the moment the module loads until `restoreSession` has answered and, if it
   * declined, `ensureFirstPane` has run. While it is false the store's `tabs` describe a
   * window that has not opened yet rather than a workspace anybody arranged, and
   * `saveSession` refuses to write — see there for what that cost.
   *
   * Not a ref in `App`, and not derived from `tabs.length`: a window with no tabs is a
   * state a person can reach by closing the last one, and it has to be saveable.
   */
  bootstrapped: boolean;
  /**
   * A last session is saved that this window could not read, so it saves none of its own over it
   * (#1050). Until the saved one is deleted, which switching restore off does.
   */
  sessionUnread: boolean;
  /** Startup has decided the panes. Idempotent; nothing sets it back. */
  markBootstrapped: () => void;
  /**
   * Reopen the last session, returning false when there was nothing to reopen.
   *
   * `freshPane` supplies a pane for each saved one; the caller owns pane construction
   * because it knows the defaults a new pane needs.
   */
  /**
   * Fill the Deck with the Threads this project has already run.
   *
   * Separate from `restoreSession` on purpose: that is gated on a setting about panes,
   * and whether yesterday's Threads are worth showing is not that question.
   */
  loadRecentThreads: () => Promise<void>;
  /**
   * Forget one Thread — its row and its events. Blocks survive.
   *
   * Optimistic: the row leaves the Deck at once and comes back if the delete failed,
   * because the press is about that row and the answer belongs to it.
   */
  /**
   * Give a Thread a name of your own, replacing the one taken from its first prompt.
   *
   * A workspace accumulates a dozen Threads inside an afternoon and several of them are
   * called "Pew pew".
   */
  renameThread: (threadId: string, title: string) => Promise<void>;
  forgetThread: (threadId: string) => Promise<void>;
  /** Forget every Thread. Blocks survive. Not optimistic: this one cannot be undone. */
  forgetAllThreads: () => Promise<void>;
  /** What a stop said about the Thread's worktree, kept so a kept one can be retried. */
  noteStopOutcome: (threadId: string, outcome: api.WorktreeOutcome) => void;
  restoreSession: (
    freshPane: (saved: SavedPane) => Pane,
  ) => Promise<boolean>;
  removePane: (paneId: string) => void;
  setActivePane: (paneId: string) => void;
  addTab: () => string;
  setActiveTab: (tabId: string) => void;
  /**
   * Close a tab and every pane in it.
   *
   * Unconditional: whether to ask first is a question about what Tervin can see in the
   * tab, and it is answered by the caller — `requestCloseTab` in `App.tsx` — so that this
   * stays the one way a tab actually goes away, whichever route asked for it.
   */
  closeTab: (tabId: string) => void;
  /**
   * Keep what closing a tab or pane is about to lose, so Reopen can bring it back (#563).
   * Called by the person's close routes in `App.tsx` only, before the close itself.
   */
  rememberClosed: (
    scope: "tab" | "pane",
    id: string,
    serialisePane: (paneId: string) => string | null,
  ) => void;
  /** Bring back the newest close still within the window, or answer false. */
  reopenClosed: (freshPane: (saved: SavedPane) => Pane) => boolean;
  /**
   * Move a tab to a position in the strip.
   *
   * The array is the order, and it is the only copy of it: `TabStrip` maps over `tabs`,
   * `buildSnapshot` walks the same array, and the saved active index is a `findIndex`
   * into it. So splicing here is the whole of a reorder — including the part that
   * survives a restart — with no second ordering to keep in step.
   *
   * `toIndex` is clamped rather than rejected, because both callers compute an index
   * that can fall outside: a drop past the last tab, and a keyboard move at either end.
   * Clamping is what makes the chord stop at the end of the strip instead of wrapping,
   * which would move a tab the length of the strip on one keystroke.
   */
  moveTab: (tabId: string, toIndex: number) => void;
  /** Move several tabs together to a gap in the strip, 0 being in front of the first (#975). */
  moveTabs: (tabIds: string[], gap: number) => void;
  /** Keep tabs at the front of the strip, or let them go. A pinned tab is in no group. */
  setTabsPinned: (tabIds: string[], pinned: boolean) => void;
  /** Hold back macOS's notices from these tabs, or let them through. What waits stays drawn. */
  setTabsMuted: (tabIds: string[], muted: boolean) => void;
  /** Raise or dismiss the close question. Null dismisses; the tab stays. */
  setPendingClose: (pending: PendingClose | null) => void;
  /** Split the focused pane, returning the id the new pane should use. */
  splitFocusedPane: (direction: SplitDirection, newPane: Pane) => void;
  resizeFocusedSplit: (splitId: string, dividerIndex: number, delta: number) => void;
  /**
   * Put a divider where a drag says it is, as a fraction of its split's extent.
   *
   * Separate from `resizeFocusedSplit` because a pointer knows where it is and a
   * keyboard only knows which way it went. Sharing one clamp rather than one signature
   * is what matters, and `setDividerPosition` is where that lives.
   */
  moveFocusedDivider: (splitId: string, dividerIndex: number, position: number) => void;
  focusAdjacentPane: (forward: boolean) => void;
  /**
   * Move the keyboard to the pane beside the focused one, by the tab's geometry rather
   * than by focus order. Nothing moves at the edge of the tab.
   */
  focusPaneToward: (dir: PaneDirection) => void;
  /** Move the divider nearest the focused pane one step the way `dir` points. */
  resizeFocusedToward: (dir: PaneDirection) => void;
  /** Give every split in the active tab equal shares. */
  equalizeTab: () => void;
  /**
   * Put the active tab's panes in a preset's shape, keeping every shell. Says so rather
   * than doing nothing when the tab has one pane.
   */
  arrangeTab: (preset: ArrangePreset) => void;
  /**
   * Swap the focused pane with its neighbour in a direction; the keyboard goes with it.
   * Nothing moves at the edge of the tab.
   */
  movePaneToward: (dir: PaneDirection) => void;
  /**
   * A pane carried onto another pane of its tab: beside it on `edge`, or into its place on
   * `centre`. The pane carried takes the keyboard. Nothing moves onto itself.
   */
  dropPane: (paneId: string, targetId: string, edge: DropEdge) => void;
  /**
   * A pane carried into another tab, split right of that tab's focused pane, and that tab
   * brought forward. The tab it left goes when it held nothing else; the pane's record does
   * not, because its shell has only moved.
   */
  movePaneToTab: (paneId: string, tabId: string) => void;
  /**
   * The tab of a Task's worktree (spec 051, US8): brought forward when it is open, or a
   * new one, pinned under the Task's title, holding one login shell there and bound to no
   * Thread. Says so and opens nothing when the worktree is not on disk any more.
   */
  openTaskTab: (task: { title: string; worktree: string }) => Promise<void>;
  swapFocusedPane: () => void;
  /**
   * Move a pane out of its split and into a tab of its own.
   *
   * The pane keeps running: this is a change of where it is drawn, not of what is in it.
   * `beginPaneMove` is what makes that true — the pane unmounts under one tab and mounts
   * under another, and without the mark its teardown would close the shell.
   *
   * Returns whether the pane moved. It does not when the pane is the only one in its
   * tab, which is a state the user can see and act on, so it says so rather than doing
   * nothing quietly.
   */
  detachPane: (paneId: string) => boolean;
  toggleZoom: () => void;
  /**
   * Switch broadcast on over the active tab's panes, or off.
   *
   * Switching on takes the tab's panes as they are now, less any bound to a Thread or on
   * the alternate screen, each named on the rail with why; see {@link Broadcast} for why
   * the set never grows by itself afterwards. Declined when fewer than two are left in,
   * because a broadcast to one pane is typing — and it says why on the rail rather than
   * doing nothing, since the chord and the palette row both promise something happens.
   *
   * Both routes to it — the chord and the palette — call this rather than repeating the
   * sentence or the exclusions, so a mode with this much consequence cannot end up
   * disclosed, or scoped, differently on one path than on the other.
   */
  toggleBroadcast: () => void;
  /**
   * Add one pane to the broadcast in force, an agent's or a full-screen program's included:
   * only while one is on, and nothing for a pane already a member. The palette's "Add this
   * pane to the broadcast" row is its one caller, and passes the pane in focus.
   */
  addToBroadcast: (paneId: string) => void;
  markPaneExited: (paneId: string, exitCode: number | null) => void;
  /**
   * A spawn for this pane is in flight, or is not any more.
   *
   * The honest half of reconnection. Tervin cannot resume an SSH session — the
   * far-side shell and everything in it ended when `ssh` did — so what it reports
   * while a Reconnect is running is not a connection state but its own: it has
   * asked for a new session and has not been answered.
   */
  setPaneConnecting: (paneId: string, connecting: boolean) => void;
  /**
   * This window lost the supervisor that was holding this pane's session.
   *
   * Records the reason and nothing else. It does not mark the pane exited, does not
   * clear the supervisor id, and does not touch the exit code, because none of those
   * were observed: what is known is that the connection ended, and the session behind
   * it is unaccounted for. The id in particular has to stay — it is what the pane's
   * offer to look for the session again is made with.
   */
  markPaneSupervisorLost: (paneId: string, reason: string) => void;
  /**
   * A shell answered in this pane.
   *
   * Clears the exit that a Reconnect was answering, so a pane that has come back
   * stops saying it is disconnected. Called on every spawn rather than only on a
   * reconnect, so there is one place where "a session is running here" is recorded.
   *
   * It clears a lost supervisor for the same reason and by the same argument: a pane
   * with a session in it is one this window can see, however it got there.
   */
  markPaneRunning: (paneId: string) => void;
  /** A shell on this machine started in a pane saved as remote (#409): it is remote no longer. */
  markPaneLocal: (paneId: string) => void;
  /**
   * Record which session the supervisor is running in this pane, or that none is.
   *
   * Written from the answer to a spawn or an attach and cleared on the exit, so what
   * a snapshot saves is an id something confirmed rather than one this side hoped
   * for. Clearing also drops any `attachId` the pane was restored with: a key that
   * has already been tried and either taken over or refused has nothing left to say.
   */
  setPaneBackend: (paneId: string, backendId: string | null) => void;
  /**
   * A pane rang the bell.
   *
   * The decision about whether that deserves a marker is made here rather than in the
   * pane, because the pane knows it is unfocused but not whether its tab is the one on
   * screen — and a bell in the pane the user is already watching needs no second
   * signal, it has just pulsed its own border.
   */
  markPaneBell: (paneId: string) => void;
  /**
   * Spec 050: every bell and program-notification mark cleared at once, from the menu
   * bar's Mark Read. A Thread or a program still waiting is not a mark and stays.
   */
  clearPaneBells: () => void;
  /**
   * A pane started, or stopped, reading input it does not echo.
   *
   * The host's observation of the pty's line discipline, arriving on
   * `pane://secure-input`. It is only ever set from that event: the window has no way
   * to work the answer out, and a second source would be a guess sitting beside a
   * measurement.
   *
   * See {@link Pane.secureInput} for what holding one gates.
   */
  markPaneSecureInput: (paneId: string, active: boolean) => void;
  /**
   * A pane changed directory.
   *
   * The backend has emitted `pane://cwd` since Blocks existed and nothing listened, so a
   * pane's `cwd` stayed whatever it was at spawn — which made the status rail stale, saved
   * the wrong directory in a session, and made per-pane completion impossible.
   */
  setPaneCwd: (paneId: string, cwd: string) => void;
  /**
   * The program in a pane named itself, through OSC 0 or OSC 2.
   *
   * `paneId` is the store's, not the backend's — see `noteBlockStarted` below for why
   * that distinction has already cost this codebase a working feature.
   *
   * An empty title clears the name rather than setting a blank one: a program that
   * writes `\033]0;\007` is putting the title back, not renaming the tab to nothing.
   */
  setPaneTitle: (paneId: string, title: string) => void;
  /**
   * The program in a pane stated its progress, or cleared it, through OSC 9;4.
   *
   * `paneId` is the store's, resolved by the pane that saw the event, for the
   * reason `noteBlockStarted` takes the store's. `null` is the program's own
   * st=0 — a withdrawal, arriving as removal so a cleared indicator and one that
   * never existed are the same absence.
   */
  setPaneProgress: (paneId: string, progress: PaneProgressShown | null) => void;
  /**
   * The program in a pane reported its status, withdrew it, or a shell prompt began
   * after it, through OSC 7501. A prompt ends `working`, `blocked` and `idle`: a
   * program that was killed never says it stopped, and the protocol ends its claim
   * there. `done` and `error` are what a program leaves behind to be found, and stay
   * until replaced, withdrawn, or the pane's process ends.
   */
  applyProgramStatusChange: (paneId: string, change: api.ProgramStatusChange) => void;
  setPaneAgentPaused: (paneId: string, paused: boolean) => void;
  /** What the host found, by backend id. A pane it does not name keeps what it had. */
  noteCodexSessions: (found: Record<string, string | null>) => void;
  /**
   * Record, or withdraw, this pane's reason for recording no command boundaries.
   *
   * `null` withdraws it, and only evidence may: the pane calls this with null when a
   * mark arrives or a Block forms, never because time passed or because a state looked
   * ambiguous. `paneId` is the store's, resolved by the pane that saw the event, for
   * the reason `noteBlockStarted` takes the store's.
   */
  setPaneNoBlocks: (paneId: string, reason: string | null) => void;
  /**
   * Record, or withdraw, this pane's reason for recording Blocks it cannot place.
   *
   * Separate from `setPaneNoBlocks` because the two states are mutually exclusive and
   * each has to be able to take the other back: a pane that loses its command marks
   * after losing its end mark has stopped forming Blocks, and the sentence about
   * drawing them would then be describing Blocks that no longer exist.
   */
  setPaneUnplacedBlocks: (paneId: string, reason: string | null) => void;
  /**
   * Name a tab, and pin the name.
   *
   * Pinning is the point: an unpinned tab follows whatever the program in its pane
   * calls itself, so a rename that did not pin would survive until the next prompt.
   * An empty name is the way back — it drops the pin and the tab follows its panes
   * again, which is otherwise a state with no route out of it.
   */
  renameTab: (tabId: string, title: string) => void;
  /** Give a tab a colour, or take it away with null (#572). */
  setTabColour: (tabId: string, colour: TabColour | null) => void;
  /**
   * Put a tab in a named group, beside the group's other tabs, or take it out with an empty
   * name (#572). A tab joining takes the group's collapse with it.
   */
  setTabGroup: (tabId: string, group: string) => void;
  /** Collapse or expand every tab of one group (#572). */
  setGroupCollapsed: (group: string, collapsed: boolean, space?: string) => void;
  /**
   * Name a pane, or give it back its ordinal.
   *
   * No pin, unlike {@link renameTab}: nothing but a person writes {@link Pane.name}, so
   * there is no source for it to outrank. An empty name is still the way back, and it is
   * the same way back, because a control whose undo is spelled differently on the two
   * surfaces it appears on is a control with two undos to remember.
   */
  renamePane: (paneId: string, name: string) => void;
  /** Puts an external tool's status on a pane, or takes it away when `text` is empty. */
  setExternalStatus: (paneId: string, actor: string, text: string) => void;

  setAppearance: (patch: Partial<Appearance>) => void;
  /** Read the Ghostty config again, after it changed or its switch did. */
  readGhostty: () => Promise<void>;
  /** Stop holding a field as set in Tervin, so Ghostty's value is drawn. */
  takeFromGhostty: (field: GhosttyField) => void;
  /**
   * Choose how much Tervin explains.
   *
   * In force the moment it is set, with the settings row following best-effort — the
   * same shape as {@link setAppearance} and {@link setKeybinding}, and for the same
   * reason: a settings write must not block a control, and a failed one costs the
   * memory of the choice after a restart rather than the choice itself.
   */
  setDisclosure: (level: DisclosureLevel) => void;
  /**
   * Record what the operating system is set to, and follow it if asked to.
   *
   * Named for what it does rather than for what it causes: the same call arrives at
   * startup, from `tauri://theme-changed`, and from a host that could not answer, and
   * only one of those is a change. Whether anything happens is decided here, by
   * comparing the chrome in force before and after — so an observation that repeats the
   * last one costs nothing, and with sync off nothing is applied at all.
   */
  observeSystemAppearance: (system: SystemAppearance) => void;
  /**
   * Store a palette the user wrote, replacing any earlier one with the same id.
   *
   * Returns the sentence saying why it was refused, or null. Refused rather than
   * silently dropped because the registry turns down a palette that takes a built-in id
   * — and a saved palette that never appears in the picker, with nothing said, is the
   * failure the registration result exists to prevent.
   *
   * Applying is the caller's decision, not this one's: saving a palette you are not
   * using should not change what is on screen.
   */
  saveCustomPalette: (palette: TerminalPalette) => string | null;
  /** Take the host's listing of the installed extensions, and register their palettes. */
  setExtensions: (rows: api.ExtensionRow[]) => void;
  /** Read them again, where what they add is about to be offered: a copy can change at any time. */
  refreshExtensions: () => Promise<void>;
  /**
   * Forget a palette the user wrote.
   *
   * A workspace still on that palette moves back to the default here, out loud. It would
   * otherwise resolve to the default anyway — `findPalette` falls back — but the picker
   * would go on showing nothing selected and the stored id would name a palette that no
   * longer exists.
   */
  deleteCustomPalette: (id: string) => void;
  /**
   * Bind an action to a chord, or to nothing.
   *
   * `null` is a deliberate unbinding rather than an absent override: the action
   * leaves the keymap, and the chord it used to answer reaches the terminal again.
   * An absent entry is the third state and means something else entirely — follow
   * the default — which is what `resetKeybinding` below writes.
   */
  setKeybinding: (id: string, keys: string | null) => void;
  /**
   * Apply several binding changes as one.
   *
   * Resolving a conflict is two changes that are one decision — the chord moves to the
   * action that just took it, and the action that had it is unbound — so they are one
   * write, and one row with both actions on one chord is never stored between the two.
   *
   * A patch rather than a whole map, so a caller cannot silently drop a row it did not
   * know about. `null` unbinds, exactly as in `setKeybinding`, and `undefined` drops the
   * override, exactly as in `resetKeybinding`.
   */
  setKeybindings: (patch: Record<string, string | null | undefined>) => void;
  /**
   * Drop the override for an action, so it follows `DEFAULT_BINDINGS` again.
   *
   * The entry is deleted rather than rewritten with today's default chord, and the
   * difference is invisible on screen and permanent underneath: a stored `mod+k`
   * cannot say whether it means "the default" or "this chord specifically", so the
   * merge has to treat it as the second, and the action would stop following a
   * default that changes in a later release. That is the same failure storing only
   * overrides exists to avoid, arrived at one row at a time.
   *
   * An id with no override is a no-op: it writes the same set back rather than
   * failing, so a stale click cannot invent an entry.
   */
  resetKeybinding: (id: string) => void;
  /**
   * Drop every override at once, including ones naming actions that no longer exist.
   *
   * Whole-set rather than a loop over `resetKeybinding`, which would write the
   * settings key once per row and leave a partially-reset set stored if one write
   * failed halfway.
   */
  resetAllKeybindings: () => void;
  /**
   * Start or stop waiting for the chord an action should take.
   *
   * Nothing is written by this: it only says that the next keypress is being read as
   * a name rather than obeyed as a command. The editor decides what to do with the
   * chord it captures, and calls `setKeybinding` if it decides to keep it.
   */
  setRecordingBinding: (id: string | null) => void;
  /**
   * Add a binding the user authored whole.
   *
   * Validation is the editor's job — the argument, the chord's shape, the conflict
   * audit all happen where there is a screen to refuse on. Storage is this one's.
   */
  addCustomKeybinding: (binding: CustomBinding) => void;
  /** Remove a user-authored binding. An unknown id changes nothing. */
  removeCustomKeybinding: (id: string) => void;
  /** Hold or release a sequence's first chord. Transient; nothing is written. */
  setPendingKeyPrefix: (keys: string | null) => void;
  /**
   * Read what is stored: at launch, after a saved `settings.toml`, and `only` one row after another
   * window changed it. `records` is false where another window adds the change to the history.
   */
  loadAppearance: (how?: { records?: boolean; only?: string }) => Promise<void>;

  refreshEnvironment: () => Promise<void>;
  /**
   * Re-read the environment because who owns the panes has just changed.
   *
   * `environment.supervisor.lost` is the one field in that snapshot which moves without
   * the user doing anything. Rust reads it live off the connection on every call — see
   * `Terminals::status`, "read rather than remembered, so this row cannot go on
   * describing a connection that has since ended" — but the UI holds a copy, and the
   * copy was only re-taken when a project was opened or a shell integration installed.
   * Neither of those happens when a daemon stops. So Settings drew a green dot and a
   * bare socket next to panes the same window had just told the user it could not
   * reach, which is precisely the claim the field exists to prevent.
   *
   * Called on both edges and not only the loss. A pane that takes its session back has
   * reconnected the client that field is read from, so a cache refreshed on the way
   * down alone would trade a stale "connected" for a stale "unreachable" — the same
   * defect facing the other way, and harder to notice because it errs quietly.
   *
   * The whole environment is re-read rather than `lost` patched in from the event's own
   * `reason`: the row is decided in Rust, and one assembled here from two sources would
   * be two answers to one question. `refreshEnvironment` is not called directly because
   * a disconnection arrives once *per pane* — a supervisor holding six of them is still
   * one connection ending — and six overlapping reads would not merely be six round
   * trips that each stat the shell search path, they would land in whatever order they
   * finished in, which is how a cache ends up holding an answer older than the one it
   * replaced. Reads are serialised instead, and a burst costs one read plus one more
   * for everything that arrived during it.
   */
  supervisorChanged: () => void;
  /**
   * Read this project's `.tervin/`, and say on the rail when there is one to look at.
   *
   * The sentence is the whole of what opening a project does: a listing of somebody
   * else's commands is not something to put in front of a person before they have asked
   * for it, and a directory nobody is told about is one they find out about later.
   */
  refreshWorkspaceDir: () => Promise<void>;
  /**
   * Answer the question about this project's `.tervin/` — or take the answer back.
   *
   * The digest of the listing that was on screen goes with it, so an answer cannot land
   * on files that arrived after it was read; the host refuses in that case, and this
   * re-reads so what is on screen is what is there now.
   */
  answerWorkspaceDir: (granted: boolean) => Promise<void>;
  /**
   * Take on a project root the host has already moved to, and rebuild what described
   * the previous one.
   *
   * Three ways into this exist — the picker, a `tervin://project` link, and the focused
   * pane's cwd following a `cd` — and all three arrive after the change: `open_project`
   * has already moved the host's own root, started the index rebuild, written
   * `LAST_PROJECT_KEY` and reloaded the triggers, so this is the window catching up
   * rather than asking. Which makes the set of caches rebuilt afterwards a decision
   * about which directory the surfaces describe, and three copies of it are three
   * chances for one of them to fall a cache behind. That already happened once in a
   * smaller form: the link handler and `chooseProject` each carried the list with a
   * comment saying the order was the other's.
   *
   * `root` is the absolute path the host answered with, not the one it was asked for —
   * `set_project_root` expands and validates, and `follow_project_root` resolves to the
   * repository enclosing the cwd rather than the cwd itself. Written straight into
   * `environment` rather than read back, because following a `cd` has no round trip to
   * read it from and every surface draws the root out of that field.
   *
   * Deliberately no `refreshEnvironment`: nothing in that snapshot moved. It stats the
   * shell-integration files for four shells, resolves a completion driver over the
   * search path and reads the supervisor, none of which a directory change touches. The
   * two callers that *can* bring back a new notice call it themselves, first.
   *
   * A root that moves while a Thread is running puts one line on the notice rail, and it
   * is here rather than in {@link followFocusedPane} because it is true of every route
   * into a new root: the picker moves it, an opened link moves it, a `cd` moves it, and
   * in all three a session already writing somewhere goes on writing there. The sentence
   * names both directories and is taken back by {@link withdrawRootMove}.
   */
  adoptProject: (root: string) => Promise<void>;
  /**
   * Say that a project switch is beginning, before the host is asked to move.
   *
   * Called by every route into a new root and called *first*, which is the whole of what
   * it is for: {@link adoptProject} is where the window catches up, and by then the host
   * has already been somewhere else for a round trip. See {@link projectSwitches} for what
   * that gap costs a surface that only watches the root.
   *
   * Three callers, and `a_route_into_a_new_root_says_so_before_it_asks_the_host` in
   * `lib/projectswitch.test.ts` is what holds them to it: it reads the sources and fails on
   * a call to `setProjectRoot`, `followProjectRoot` or an adopted project link that does
   * not say this first. A fourth route is the thing that list exists to catch.
   */
  beginProjectSwitch: () => void;
  /**
   * Move the project root to the project enclosing `paneId`'s directory — if `paneId`
   * is the pane with focus, and if the host agrees the window should move.
   *
   * The decision this implements was taken by the owner on 2026-08-22 and is not the
   * implementation's to revisit: **the project root follows the focused pane's cwd.**
   * It exists because four surfaces disagreed and the one deciding where an agent writes
   * was the wrong one — the pane footer read `…/tervin-testbed`, everything else read a
   * root resolved once at launch, and a Thread started from that window edited the real
   * repository while its header named the scratch one. The alternative — a root fixed at
   * launch and moved only by "Open a different project" — was rejected for keeping the
   * footer and the tag disagreeing by design, which is what the owner read and believed.
   *
   * Three refusals live here and the rest live in Rust. Here: a pane that is not the
   * focused one, a pane that is remote, and a directory the root was already decided
   * from. In `state.rs::project_root_for`: the enclosing repository rather than the
   * literal cwd, never `/` or the home directory, and never a directory Tervin cut for
   * a Thread. Both halves have to hold — this one can only decline to ask.
   *
   * Started by `followFocusChanges` and by nothing else — a subscription on the focused
   * pane's directory rather than a call at the end of each setter that can move it,
   * because the list of those setters was wrong the first time it was written and a list
   * is what a new one can be left off. Read that function for which four routes were
   * missing and what it cost.
   *
   * Still takes the pane rather than reading the focused one. The subscription hands it
   * the focused pane every time, so the first refusal below never fires from there — it
   * is what keeps this action correct for any caller, and it is the guard
   * `docs/ARCHITECTURE.md` names for a background pane's `cd`. Free to call as often as
   * a shell reports a directory: it compares against {@link followedCwd} before it asks
   * anything, and the common case — a prompt redraw inside the project already open — is
   * a comparison and no round trip.
   *
   * The other half of the decision — that a move made under a running Thread is not
   * silent — is {@link adoptProject}'s, because a `cd` is only one of the ways the root
   * moves and the consequence is the same for all of them.
   */
  followFocusedPane: (paneId: string) => Promise<void>;
  /**
   * Take back the sentence about a root that moved under a running Thread, once no
   * Thread is running.
   *
   * The claim is about a session still working in a directory the window has left. When
   * that session ends the sentence is about nothing, and a rail that goes on carrying it
   * is Tervin describing a Thread the user finished with minutes ago. `clearNotice`
   * rather than `dismissNotice`, for the reason `refreshWorkspaceDir` gives: this is
   * Tervin withdrawing its own claim, not the user saying they have read it.
   *
   * Called from both places the store learns that a session has stopped, because there
   * are two and neither sees what the other does. {@link setThreadState} is fed by a
   * window-wide `thread://state` listener, so it is the one that reaches a Thread
   * finishing in the background while the user is on another surface — which is the
   * ordinary thing to be doing while an agent works. {@link refreshThreadInfo} carries
   * the registry's `null`, which is what End Thread produces and what no state event
   * announces. Hanging this on the poll alone left the line up for the rest of the
   * session, because that poll follows the selected Thread and only while the Agents
   * surface is mounted.
   */
  withdrawRootMove: () => void;
  refreshGit: () => Promise<void>;
  refreshBlocks: (filter?: api.BlockFilter) => Promise<void>;
  /**
   * Read the parsed diagnostics of the listed Blocks that reported any.
   *
   * One round trip per Block and one whole Block body across the boundary, so it is
   * bounded twice: to the summaries whose `error_count + warning_count` is above zero,
   * and to {@link MAX_DIAGNOSTIC_BLOCKS} of those. `blocksQuery` answers with up to 300
   * summaries, and a walk of the list would be 300 calls to draw a band 172px tall.
   *
   * Cached by Block id and never re-fetched: a Block is a finished command, so what its
   * output parsed into is fixed. Failures are dropped rather than announced — this runs
   * when a surface opens rather than when a control is pressed, and a notice rail filling
   * up because the dock could not read a row would be the app shouting about something
   * nobody asked for. What the reader sees instead is the dock's own count.
   *
   * `summaries` is the scope to read, and it is a parameter rather than `blocks` because
   * that array belongs to History: it is one shared query result and History is its only
   * filter writer, so a caller that let this default would be reading whatever filter was
   * last set over there. The *cache* is rightly shared — it is keyed by Block id and a
   * Block is a finished command — and only the scope is the caller's.
   */
  readBlockDiagnostics: (summaries: api.BlockSummary[]) => Promise<void>;
  /**
   * A command started in a pane.
   *
   * `paneId` is the store's, not the backend's: the two are different strings, and only
   * the pane component holds both. Passing the wrong one would register a running Block
   * against a pane that does not exist, and the tab would never be marked.
   */
  noteBlockStarted: (paneId: string, blockId: string, command: string) => void;
  /**
   * A command ended, however it ended. The persisted row is what carries it from here.
   *
   * `status` is the Block engine's verdict, taken from the event rather than worked out
   * again: it is what the tab's marker reports while the pane it happened in is out of
   * sight, and a second opinion about the same command is a second opinion to disagree.
   */
  noteBlockFinished: (blockId: string, status: api.BlockStatus) => void;
  /**
   * Forget everything this pane had running.
   *
   * Called when its shell exits and when its terminal goes away, because both mean the
   * same thing: Tervin can no longer see what that command is doing. Without this a pane
   * killed mid-command would show it running for the rest of the session.
   */
  clearRunningBlocks: (paneId: string) => void;

  /**
   * Read the host's task registry.
   *
   * Called once at startup, and it is not redundant with the live feed: both producers
   * Tervin has run inside `AppState::new`, before there is a window to announce to, so
   * the startup index walk and the retention prune have already happened and been
   * finished by the time anything can subscribe. Without this read they would be
   * invisible for the life of the session.
   */
  refreshTasks: () => Promise<void>;
  /**
   * One task started, or moved, or ended.
   *
   * Replaces by id rather than appending, because `task://changed` carries the whole
   * task on every change: a finish that appended would leave the started copy on the
   * Deck for ever, saying the work is still running.
   */
  noteTaskChanged: (task: api.BackgroundTask) => void;

  /**
   * A program asked to write the system clipboard.
   *
   * Decides between the three outcomes rather than always queueing: the setting may say
   * deny, the host may already have been answered "always", and only what is left is a
   * question. All three say what happened — a clipboard that changes with no trace, and
   * a request refused in silence, are both worse than a line in the rail.
   *
   * `paneId` is the store's, resolved by the pane that saw the event, for the same
   * reason `noteBlockStarted` takes the store's.
   */
  requestClipboardWrite: (request: Omit<ClipboardRequest, "id">) => void;
  /**
   * Answer one request, and optionally remember the answer for its host.
   *
   * `remember` only ever records an allow. There is no remembered deny, because a
   * remembered deny and the `deny` setting are the same thing said twice, and the
   * setting is the one with a control that can undo it.
   */
  answerClipboardRequest: (id: string, allow: boolean, remember: boolean) => void;
  /** Drop a host's standing permission. The undo for "always allow", without which it is a grant with no exit. */
  forgetClipboardHost: (host: string) => void;
  noteClipboardReadAsked: (paneId: string, asked: api.ClipboardReadAsked) => void;
  noteClipboardReadRefused: (paneId: string, refused: api.ClipboardReadRefusal) => void;
  /** Hand the clipboard over or do not, or let the row's host ask from now on. */
  answerClipboardRead: (id: string, yes: boolean) => void;
  forgetClipboardReadHost: (host: string) => void;

  refreshAgents: () => Promise<void>;
  /**
   * Re-read the configured profiles, and nothing else.
   *
   * Split out for `config://reloaded`: `agents.toml` changing says nothing about what
   * is *installed*, and running discovery on every save would spawn a subprocess per
   * agent because somebody edited a line. Resolves to whether the read succeeded, which
   * is what {@link refreshAgents} branches on.
   */
  refreshAgentProfiles: () => Promise<boolean>;
  /**
   * Re-count what each runtime has sent that Tervin could not classify.
   *
   * Its own call rather than part of {@link refreshAgents} because it is the one of
   * the three that is a database read: profiles come off disk, discovery spawns a
   * subprocess per agent, and this is a `count(*)` — putting it behind discovery would
   * mean a slow probe deciding when a number gets drawn. It is also the one that keeps
   * changing while the app runs, so the surface reading it asks again on mount.
   */
  refreshAgentsUnclassified: () => Promise<void>;
  /**
   * Re-read `terminals.toml` into the store, and resolve what the default opens.
   *
   * Resolves to whether the read succeeded. A failure is reported and leaves whatever
   * was loaded in place, for the reason the host's own reload does: a set that was
   * working is better than an empty one.
   */
  refreshTerminalProfiles: () => Promise<boolean>;
  /**
   * Write the profile set, then adopt whatever the host accepted.
   *
   * Resolves to the path written, or null when the host refused — with the refusal
   * already in the notice rail, because it is a sentence about what the user typed.
   */
  saveTerminalProfiles: (
    profiles: api.TerminalProfile[],
    defaultProfile: string | null,
  ) => Promise<string | null>;
  /**
   * Open a terminal profile in a new pane.
   *
   * The resolution is asked for fresh rather than taken from the stored profile: `~` in
   * a directory or an environment value is expanded by the host, and expanding it here
   * would be the UI guessing at a home directory it has no business knowing.
   */
  launchTerminalProfile: (id: string, cwd?: string | null) => Promise<void>;

  /**
   * Re-read every saved pane arrangement from the workspace database.
   *
   * One read for the listing and one per row for the document, because
   * `workspace_list` deliberately returns names rather than whole pane trees. A user
   * has a handful of these and the panel that shows them opens on a click.
   */
  refreshLayouts: () => Promise<void>;
  /**
   * Save the current arrangement under a name.
   *
   * `commands` is keyed by *current* pane id — the ids the form displayed — and holds
   * the optional command line to type into each pane when the configuration is opened.
   * Resolves to whether it was written; a refusal is already in the notice rail.
   *
   * Saved under the window's project root (spec 051, US7), and of one tab only when
   * `tabId` names it ("Save this tab as a layout").
   */
  saveLayout: (
    name: string,
    commands: Record<string, string>,
    tabId?: string,
    /** Other windows' tabs, and the questions that make it a template (#982). */
    extras?: LayoutExtras,
  ) => Promise<boolean>;
  forgetLayout: (id: string) => Promise<void>;
  /**
   * Open a saved arrangement: its tabs are added beside the ones already open.
   *
   * Added rather than replacing, because a launch configuration is a thing you open
   * *as well* — closing the tabs someone is working in would be an irreversible action
   * behind a button called Launch.
   *
   * Synchronous, unlike the other launch paths here: everything a pane needs was saved
   * with the configuration, so there is nothing to ask the host for. A template is the
   * exception (#982): it is handed to the panel that asks, and opens from there. What the panes run
   * comes from the document; how they are drawn is decided again from the terminal
   * profiles in force, which is the same split session restore makes and for the same
   * reason.
   */
  openLayout: (config: LaunchConfiguration) => void;
  /** Forget a pane's stored command and the agent it came from, once offered or given up on. */
  clearPendingCommand: (paneId: string) => void;
  /**
   * Give a pane a command to offer at its prompt, as a launch configuration's is offered.
   * Used for the resume of an agent seen in a restored pane that no supervisor handed back
   * (#334); offered and typed only on a press, never submitted.
   */
  setPendingCommand: (paneId: string, command: string) => void;

  refreshApprovals: () => Promise<void>;
  /**
   * Answer a pending permission request.
   *
   * In the store because the approval sheet will not be the only rendering a decision
   * comes from — spec 15.4 puts a permission card over the same request in the context
   * inspector. A decision path per rendering is a second `rules_resolve` call site, and
   * so a second audit entry for one decision, differing by however far the copied
   * closure drifted. One call site is what keeps that record singular.
   *
   * `outcome` is passed through untouched: what a decision means is the rules engine's
   * vocabulary, not this store's. Resolves to whether the host accepted it; a refusal is
   * already in the notice rail.
   *
   * The host's own answer lands in {@link WorkspaceState.lastApprovalAnswer} on the way
   * past, because a decision has a second audience: whatever raised the request is
   * waiting to hear what happened to it, and the boolean here says only that the call
   * went through.
   */
  resolveApproval: (
    requestId: string,
    outcome: Record<string, unknown>,
  ) => Promise<ApprovalAnswer | false>;
  /** Refuse a request, and add a rule that refuses exactly its line from now on. */
  alwaysDeny: (request: api.ApprovalRequest) => Promise<ApprovalAnswer | false>;
  /**
   * Take in a decision this window did not make.
   *
   * The macOS notification banner and the menu-bar Deck answer requests through the
   * host, which puts the answer on `rules://resolved` rather than returning it here — so
   * {@link WorkspaceActions.resolveApproval}, the only other writer of
   * {@link WorkspaceState.lastApprovalAnswer}, never runs for those. Without this the
   * pending list was re-read and nothing else happened, and every caller waiting on the
   * request waited forever: a workflow step held for approval and then approved from the
   * banner did nothing at all, said nothing about why, and left its subscription
   * attached.
   *
   * The answer is published in the shape the sheet's own decisions arrive in, and with
   * the host's word untouched, for `resolveApproval`'s reason: a word this build does not
   * know is still a word a waiter can name, and interpreting it here is how a question
   * ends up recorded as answered when nobody knows what the answer was.
   *
   * Only for a press that decided something. A dismissed banner is not an answer, and
   * publishing one would settle a wait on a question that is still up.
   */
  noteApprovalAnswered: (
    requestId: string,
    result: string,
    command: string | null,
    origin?: number | null,
  ) => Promise<void>;
  /**
   * Record where a step sequence has got to.
   *
   * The only writer is `steprunner.ts`. It hands over a whole run rather than a patch,
   * so what the store holds is always one consistent picture of a run — a surface
   * reading `at` and `phase` from two different transitions would draw a step that was
   * never in flight.
   */
  noteStepRun: (run: StepRun | null) => void;
  setActiveProfile: (id: string) => void;
  setActiveModel: (model: string) => void;
  setActiveEffort: (effort: string) => void;
  setActiveMode: (mode: string) => void;
  setActiveCwd: (cwd: string | null) => void;
  /** Clear the selection so the composer starts a Thread instead of continuing one. */
  startNewThread: () => void;

  /** Ask for the agents that went on while Tervin was closed (#911). After the history. */
  takeBackThreads: () => Promise<void>;
  /** Put what the host said of a kept agent on its row. */
  noteKept: (kept: api.HeldThread) => void;
  upsertThread: (thread: ThreadView) => void;
  appendThreadEvent: (event: api.TervinEvent) => void;
  /** The host could not store this event, so it stays in memory whatever its age. */
  noteEventUnstored: (threadId: string, eventId: string) => void;
  /**
   * Register a Thread for an agent running in a pane.
   *
   * Its events arrive on the same channel as any other Thread's, and the backend emits
   * this before them so that it lands first. That ordering is still the contract and
   * still the thing to preserve; what changed is the cost of breaking it. An event for a
   * Thread the window has not heard of is now held rather than discarded, so a producer
   * that got the order wrong would draw a late timeline instead of a short one.
   *
   * `windowPaneId` is passed rather than read off `thread.pane_id` because the two are
   * different ids — see {@link ThreadView.windowPaneId}. The translation needs the
   * module that owns the terminals, which this one may not import, so the caller that
   * already has both does it. Omitted means "not resolved", which is what a test and a
   * replay both honestly are.
   */
  observeThread: (thread: api.ObservedThread, windowPaneId?: string | null) => void;
  /**
   * Show the pane a Thread is running in, remembering where this was asked from.
   *
   * False when there is no such pane in this window — a Thread Tervin started, one read
   * back from the database, one whose pane has been closed — and the caller draws its
   * control disabled with that reason rather than a button that goes nowhere.
   */
  revealThreadPane: (threadId: string) => boolean;
  /**
   * Open the Thread driving a pane, remembering where this was asked from.
   *
   * False when that pane has no Thread, or has one this window has no record of.
   */
  revealPaneThread: (paneId: string) => boolean;
  /**
   * Open a Thread from a surface that only holds its id, remembering where from.
   *
   * The third crossing, and the one that made the other two into a pattern rather than a
   * pair. A Ledger row carries `thread_id` and a Review file carries the Thread that
   * changed it, and until this existed both were an identifier printed beside a row with
   * no way to follow it — the reader had to go to the Deck and find the Thread by title,
   * which is the "the tabs do not know about each other" complaint in its smallest form.
   *
   * Asynchronous where the other two are not, and that is the whole difference between
   * them: `revealThreadPane` crosses between two things this window already holds, and
   * this one starts from a row that names a Thread the window may never have seen — a
   * ledger outlives the session that wrote it. So the timeline is read from the event
   * store first, and only a Thread that came back is crossed to.
   *
   * `label` is what the way back will say, written by the caller because only the caller
   * knows what the reader is standing on: "Back to the Ledger" is true of a run and of a
   * refusal, and the surface it names is the thing being returned to.
   *
   * False when the Thread cannot be opened — forgotten, pruned by retention, or a store
   * that would not answer. The caller draws its control disabled with the reason rather
   * than a button that goes nowhere, exactly as the other two do.
   */
  revealThread: (threadId: string, label: string) => Promise<boolean>;
  /**
   * Go back to where {@link WorkspaceActions.revealThreadPane},
   * {@link WorkspaceActions.revealPaneThread} or
   * {@link WorkspaceActions.revealThread} was pressed.
   *
   * Restores the surface, the Thread that was open, and the tab and pane that were
   * focused — all four, because losing any one of them is what made the crossing cost
   * something. A no-op when nothing was recorded.
   */
  returnFromReveal: () => void;
  setThreadState: (threadId: string, state: api.ThreadState) => void;
  setActiveThread: (threadId: string | null) => void;
  /**
   * Load a Thread that is not in memory, from the event store, and select it unless told not to.
   * Told not to, an id with nothing recorded makes no row, so its absence can be said.
   *
   * Needed because a Thread can be reached from prompt history long after its session
   * ended — the events are persisted, but the in-memory view only holds Threads this run
   * has seen.
   */
  openStoredThread: (threadId: string, select?: boolean) => Promise<void>;
  /**
   * Read a stored row's events into it without making it the active Thread (spec 010 T046):
   * what the Graph surface's track draws a relaunched window's Threads from. A row whose
   * history is already read ({@link historyRead}) is left alone, live events heard before the
   * read are kept after it, and it stays a record (`storedOnly`).
   */
  loadThreadEvents: (threadId: string) => Promise<void>;
  /**
   * Re-read one Thread's live facts, and release a held prompt if the turn has ended.
   *
   * The release lives here because this is the only place that learns a turn is over:
   * nothing pushes `turn_active`, it arrives on this call and on no other, and the
   * ThreadPanel keeps polling until the flag clears specifically so the reading settles.
   */
  refreshThreadInfo: (threadId: string) => Promise<void>;
  /**
   * Hold a prompt for a Thread whose runtime refuses a second turn.
   *
   * Whether to hold is the caller's reading of `concurrent_turns` and `turn_active`,
   * which the composer has in front of it; this only records the decision. Nothing is
   * sent, and nothing has been told — {@link refreshThreadInfo} releases it.
   */
  queuePrompt: (
    threadId: string,
    text: string,
    attachments: Record<string, unknown>[],
  ) => void;
  /**
   * Drop a held prompt without sending it.
   *
   * A turn runs for minutes, and the common reason to type during one is realising the
   * last instruction was wrong — so a hold that cannot be undone for the length of a
   * turn is its own trap. Safe in a way cancelling a sent prompt is not: the runtime
   * has never been told this exists.
   */
  /** The person's Send again: what did not go is tried once more, in order. */
  retryQueuedPrompts: (threadId: string) => Promise<void>;
  cancelQueuedPrompt: (threadId: string, id: string) => void;
  /**
   * Record what is typed in a Thread's composer, or in the composer that has no Thread
   * yet — `null`, which is {@link NEW_THREAD_DRAFT}.
   *
   * Called per keystroke, deliberately. Saving on unmount would not help: an unmount is
   * exactly the event a draft has to survive, and nothing tells a component it is about
   * to be one. The invariant this looks like it brushes — state that changes per frame
   * does not live in React — is about terminal output, and none of it passes through
   * here: scrollback stays inside its xterm. `ThreadPanel` subscribes to the whole store
   * already, so a keystroke adds a write rather than a render.
   */
  setComposerDraft: (threadId: string | null, text: string) => void;
  /** Open, edit or close the handoff window; `null` closes it. */
  setHandoffWindow: (window: HandoffWindow | null) => void;

  /** `paneThread` is the Thread whose pane it was attached in, and nothing elsewhere. */
  stageAttachment: (attachment: Record<string, unknown>, paneThread?: string) => void;
  /** Take these very ones off, wherever they are staged: what was sent, and not what came since. */
  unstage: (sent: readonly Record<string, unknown>[]) => void;
  /**
   * Take one staged item back off, by its position in the list.
   *
   * By index rather than by identity, because a staged attachment has none: it is whatever
   * object the staging call was handed, and two selections of the same length are equal in
   * every field. The composer draws the list in this order, so the index is what the reader
   * pointed at.
   */
  removeAttachment: (index: number) => void;
  clearAttachments: () => void;
  refreshConnections: () => Promise<void>;
  /**
   * Resolve one connection and open it in a pane.
   *
   * The host builds the command, which is what makes this worth a trip out: an `ssh`
   * session Tervin opens carries `-t` and the one marker a hook on the far side reads,
   * and a caller assembling `ssh <alias>` for itself would be opening a connection that
   * silently reports nothing back. Which kinds reach beyond this machine is decided
   * here too, for the same reason: it is one fact, and two readings of it would be two
   * answers to what a destructive command in that pane means.
   *
   * Failure is a notice rather than a rejection — the host's refusals are sentences
   * about a session it could not build — so a caller has nothing to catch.
   */
  openConnection: (kind: api.SessionKind, title: string) => Promise<void>;
  /**
   * tmux control-mode connections this window holds, by connection id.
   *
   * What the Connections panel reads to offer Detach on a session that is already
   * attached as tabs, and what names the session in the sentences `tmuxcc://event`
   * handlers show. An entry appears when an attach answers and goes when the
   * stream's `ended` arrives — never before, because the stream is the one thing
   * that knows.
   */
  tmuxConnections: Record<string, { session: string; host?: string }>;
  /** The kept shells being reached now, by session: one press is one connection. */
  reachingShells: readonly string[];
  /**
   * Reconnect to a shell kept on `alias` (spec 057), in place of the panes that lost it. One
   * already connected here is shown instead. `grid` is the size it will be drawn at.
   */
  reconnectShell: (
    alias: string,
    session: string,
    grid: { cols: number; rows: number },
  ) => Promise<void>;
  /**
   * Build the workspace half of a control-mode attach: a tab per tmux window, a
   * split per pane, in the shape `tmux_cc_attach` reported.
   *
   * The split *structure* is honoured — panes sharing a row sit side by side,
   * others stack — and the exact cell geometry stays tmux's own, which is what the
   * capability note beside the button says. Every pane record carries the backend
   * id the attach minted as its own id, so the ordinary write path reaches it with
   * no translation.
   *
   * `alias` is the host the session is on, and absent for a tmux on this machine. `kept` says
   * it is a shell kept there rather than a Task's run.
   */
  attachTmuxAsTabs: (attached: api.TmuxCcAttached, alias?: string, kept?: boolean) => void;
  /**
   * Apply one `tmuxcc://event` to the workspace.
   *
   * A rename follows the tmux window unless the user pinned a name; a close ends
   * the tab because tmux watched the window end; `ended` marks every mapped pane as
   * having lost its connection — the supervisor-lost claim, never an exit, because
   * no exit was observed. `arranged` and the tabs it keeps in step are `tmuxtabs.ts`'s; in a
   * tab that is not kept so, a window added mid-session is a notice.
   */
  handleTmuxCcEvent: (event: api.TmuxCcEvent) => void;
  /**
   * Open a saved connection, the way the row that named it opens it.
   *
   * The spec is the host's from when the list was read, not a fresh one: the surface
   * that offers a saved connection has already shown the command on the row, and
   * resolving again on the way to the pane would be a second answer to a question the
   * screen has already answered. The two arguments it fills in are the ones that could
   * diverge — the pane wears the user's own label rather than the alias `ssh` looks up,
   * and `remote` is the host's answer — so both surfaces that open one come through
   * here rather than each deciding.
   */
  launchConnectionProfile: (entry: api.SavedConnection) => void;

  pushNotice: (message: string) => void;
  /**
   * Record one line in the log feed.
   *
   * Takes a finished {@link LogLine} rather than an event, so classification stays in
   * `logfeed` where it is tested against the shapes it classifies, and every call site
   * is one line. Deliberately not de-duplicated the way `pushNotice` is: two identical
   * lines are two things that happened, and a log that collapsed them would be hiding
   * the repetition someone opened it to find.
   */
  noteLogLine: (line: LogLine) => void;
  /**
   * Record that a trigger matched, at the time it did.
   *
   * Takes an id and a clock reading rather than a `TriggerFired`, so nothing about the
   * matched line can reach the store through here: a surface drawing {@link
   * triggerFires} draws a time, and a payload it could read the text out of is a payload
   * somebody will eventually read the text out of. The rate this may be called at is
   * `recordTriggerFire`'s to decide — see the field.
   */
  noteTriggerFired: (triggerId: string, at: number) => void;
  /**
   * Load a prepared handoff into the composer.
   *
   * Loaded rather than sent: the user picks who receives it, and sees exactly what is
   * being shared before it leaves the machine. Which composer is the composer's own
   * answer — it writes the text into the draft for whatever Thread is active — so a
   * caller elsewhere in the interface hands over a string and nothing else.
   *
   * A non-null prompt also drops {@link WorkspaceState.preparedHandoff}, because it is
   * about to overwrite the composer: a record describing a briefing that is no longer in
   * the box would be the wrong half of the honesty rule — not a missing fact, an
   * asserted one. Null does not, and that is the difference between "the slot has been
   * emptied because the briefing reached the draft" and "different text has arrived".
   */
  setHandoff: (prompt: string | null) => void;
  /**
   * Take a Thread's briefing and point the composer at a new Thread for it.
   *
   * The deselection is the whole difference from {@link setHandoff}, and it is what
   * makes a handoff reach anybody. A briefing is a summary of one agent's work written
   * for a *different* agent, and while the source Thread is selected the composer
   * continues that Thread: `accepts_input` is true, so sending takes the
   * `api.threadSend` branch and the profile picker beside it changes nothing. The only
   * route to another agent is the one `startNewThread` opens.
   *
   * Left keyed to the source Thread the briefing was also destroyed by taking that
   * route — {@link composerDrafts} is per Thread, so pressing New Thread read the empty
   * `NEW_THREAD_DRAFT` slot and stranded the briefing under an id nothing would show
   * again. One `set` rather than two calls, so there is no render in between where
   * `pendingHandoff` is waiting and the composer still belongs to the old Thread.
   *
   * It is also what puts the briefing somewhere visible for a Thread observed in a
   * pane, where the composer is replaced by a notice: with nothing selected there is
   * no observed session, and the composer that starts a Thread is drawn.
   *
   * `prepared` is the record the briefing was built from, and is optional because not
   * every text that takes this route is one: `SpecsSurface` sends a plan to a new Thread
   * through the same door, and a plan carries no previous runtime's refusals. Absent
   * means the composer draws no strip, which is the honest reading — there is no record
   * to describe rather than an empty one.
   */
  prepareHandoff: (prompt: string, prepared?: PreparedHandoff | null) => void;
  /**
   * Take a notice off the rail, and stop the backend's list from re-delivering it.
   *
   * By index because the rail renders by index; the sentence at that index is what is
   * remembered. Deliberately not a signal to the backend: `startup_notices` is the
   * record of what Tervin decided to say this run, and a user having read one does not
   * make it untrue.
   */
  dismissNotice: (index: number) => void;
  /**
   * Take back a notice whose reason has stopped being true.
   *
   * Not `dismissNotice`, and the difference is the record it leaves. A dismissal is the
   * user saying they have read a sentence, and it is remembered so the backend's list
   * does not raise it again. This is Tervin withdrawing a claim it made — a pane that
   * said Blocks were not forming and then formed one — so nothing is remembered, and
   * the same sentence may be raised again the moment it is true again.
   *
   * Matched by text, because text is what `pushNotice` de-duplicates on and the only
   * identity a notice has. A sentence nothing raised is a no-op.
   */
  clearNotice: (message: string) => void;
  /**
   * Rewrite one row of the rail, keeping the place it is in.
   *
   * For a sentence about something that is still happening, where an append would be a
   * second row about the same thing: a trigger that is still matching says so once and
   * the count in it moves. `pushNotice` when `previous` is not on the rail — it was
   * dismissed, or this is the first — so a row taken away comes back rather than being
   * suppressed for the rest of the session.
   *
   * In place rather than appended because a row that jumped to the bottom every time it
   * changed would walk past whatever is under it while a build scrolls.
   */
  replaceNotice: (previous: string | null, next: string, blockId?: string | null) => void;
}

const APPEARANCE_KEY = "appearance";

/** Settings key holding the user's changes to the default keybindings. */
const KEYBINDINGS_KEY = "keybindings";
const SETTINGS_HISTORY_KEY = "settingsHistory";

/** Settings key holding the bindings the user authored whole; see `CustomBinding`. */
const CUSTOM_KEYBINDINGS_KEY = "keybindings.custom";

/**
 * A stored user-authored binding, or nothing for a row this build cannot read.
 *
 * Row by row for the reason the overrides are read entry by entry: this file can be
 * edited by hand, and an older or a truncated write would otherwise reach the keymap
 * as a binding that can neither fire nor be seen. `arg` and `performable` are optional
 * and kept only in the shape they are written in, so a row that gains a field in a
 * later release still loads here without carrying values this build would misread.
 */
function customBindingFromStored(row: unknown): CustomBinding[] {
  if (typeof row !== "object" || row === null) return [];
  const r = row as Record<string, unknown>;
  if (
    typeof r.id !== "string" ||
    typeof r.action !== "string" ||
    typeof r.keys !== "string" ||
    !KEY_CONTEXTS().some(([context]) => context === r.when)
  ) {
    return [];
  }
  return [
    {
      id: r.id,
      action: r.action,
      keys: r.keys,
      when: r.when as KeyContext,
      ...(typeof r.arg === "string" ? { arg: r.arg } : {}),
      ...(r.performable === true ? { performable: true } : {}),
    },
  ];
}

/**
 * Settings key holding whether zone 4, the context inspector, is on screen.
 *
 * Written as `"true"`/`"false"` for the reason the diff rendering above is, and read
 * back the same way: a column that takes 330px of a laptop's width is not something to
 * turn on because a stored row happened to be non-empty.
 */
const INSPECTOR_OPEN_KEY = "inspectorOpen";

/** Settings key holding whether the Agents panel is pinned, as `"true"`/`"false"`. */
const AGENTS_PANEL_PINNED_KEY = "agentsPanelPinned";

/**
 * Settings key holding whether the surface rail draws its labels.
 *
 * Written as `"true"`/`"false"` and read back the same way, for the reason the two rows
 * above are: a rail that expanded because a row edited by hand happened to be non-empty is
 * 156 pixels the user never asked for.
 */
const RAIL_EXPANDED_KEY = "railExpanded";

/**
 * Settings key holding how each `.tervin/` sequence last went when Tervin ran it.
 *
 * JSON, keyed by {@link originKey}, and it is a record of Tervin's own runs rather than
 * a history of the workflow: a release run by hand at a prompt leaves nothing here, and
 * the Tasks surface says "never run from Tervin" instead of implying it never ran.
 */
const WORKFLOW_RUNS_KEY = "workflowRuns";

/**
 * How many run records are kept.
 *
 * One row per sequence per project, so this is not a bound on how often anything runs —
 * a run replaces its own row. What it bounds is how many *distinct* files accumulate
 * over the life of an install, and the number that matters is the projects a person
 * moves between: sixty-four is a couple of dozen repositories with a handful of
 * workflows each, which is well past where anyone is still going back to a last-run
 * time. The oldest end goes first, because a record's only reader is someone deciding
 * whether to run that sequence again, and nobody decides that about a repository they
 * have not opened in a year.
 */
const MAX_WORKFLOW_RUN_RECORDS = 64;

/**
 * What `⌘B` and a layout mode both say when the window cannot hold zone 4.
 *
 * One sentence in one place, because two callers writing their own version of it would
 * eventually disagree about what the threshold is for. It names the column count rather
 * than the pixel width: 80 columns is the reason the threshold exists, while the number
 * of pixels that produces it depends on the terminal font and moves when that does.
 *
 * It also says the preference survives, which is the difference between this and a
 * toggle the user pressed off — and the only way of telling the two apart from outside.
 */
export const TOO_NARROW_FOR_INSPECTOR =
  () => t("store.theWindowIsTooNarrow");

/**
 * The other refusal, for the same reason the one above is a constant.
 *
 * Said by `toggleInspector` after the press and by the status rail's toggle before it,
 * which is the pair that would otherwise drift: a tooltip promising a column and a
 * notice explaining there is none are the same sentence at two moments.
 *
 * The second sentence used to name four surfaces — "Terminal, Plan, Review or History" —
 * while `inspectorVisible` refuses exactly one. Ledger, Tasks and Debug draw the column
 * and were absent from the list, so the sentence a user read while being told where the
 * inspector works left out three of the places it does. That is the palette-literal
 * defect one size smaller: a hand-written list beside a derivation that reads
 * `surface !== "agents"`. There is nothing left to keep in step, because the sentence
 * now says what the derivation says.
 */
export const NO_INSPECTOR_ON_AGENTS =
  () => t("store.theAgentsSurfaceIsThe");

/**
 * Note text that crossed the clipboard here, if the user is keeping a list.
 *
 * One function for every site, because the guard is the whole of the setting:
 * `pasteboard` itself has no opinion about whether it should be recording, so a site
 * that called `record` directly would go on filling a list the user had switched off,
 * and would do it silently.
 *
 * Here rather than in `TerminalPane` — where it used to live, beside four of its callers
 * — because the sites are not all in a pane. The Blocks panel copies a command and an
 * output, prompt history copies a prompt, and a program's OSC 52 write is answered a few
 * lines below this. Settings and the picker both say "what you copy or paste inside
 * Tervin", and a recorder only a pane could reach made that sentence broader than the
 * code: you copied a failed Block's output with the button, opened the picker for it, and
 * found an empty list beside a control that looked switched off.
 *
 * **The rule this enforces is one sentence: text this application puts on the clipboard,
 * or takes off it into a pane, passes through here.** It is a rule rather than a list
 * because a list is what went out of date.
 *
 * Not in `lib/pasteboard.ts`, which imports nothing on purpose — that is what makes
 * process exit the only eraser, and `pasteboard.test.ts` asserts it.
 */
export function noteClipboardText(text: string, intoPane?: string): void {
  const state = useWorkspace.getState();
  if (!state.appearance.pasteHistory) return;
  // `intoPane` is passed by the one route that puts text *into* a pane — the paste
  // handler — and by nothing that copies out of one. A pane reading input it does not
  // echo is at a password prompt, so this text is a password on its way there, and this
  // is the single case where Tervin can know that in advance. The list's own header
  // says it routinely holds a credential; when the credential can be recognised it is
  // not kept.
  //
  // A copy *out* of a pane is deliberately not gated on the same fact. The screen of a
  // pane that is not echoing does not have the password on it, and refusing a selection
  // the user made would be a control that silently did nothing.
  if (intoPane && state.panes[intoPane]?.secureInput) return;
  recordPasteboardText(text);
}

/**
 * Put text on the system clipboard, having been told to, and say whether it landed.
 *
 * One function, so the two routes here — a request answered by hand, and one from a host
 * that was already answered "always" — cannot drift into doing different things.
 *
 * The answer is the point. A webview refuses `writeText` while its window is not focused,
 * which is precisely the situation an OSC 52 write from a background build arrives in, so
 * "a program asked" and "the clipboard changed" are two different facts. This was
 * fire-and-forget, and the rail asserted the second one having only observed the first.
 */
async function writeSystemClipboard(text: string): Promise<boolean> {
  // Before the attempt, the same way the pane's own copy sites record: whether the
  // webview accepted the write is a permission fact about the window, not a fact about
  // what the program asked to put on the clipboard. The user approved this text leaving
  // a pane, so it is theirs to get back.
  noteClipboardText(text);
  const clipboard = navigator.clipboard;
  // Absent where the webview never exposed one. Awaiting the `undefined` that
  // `clipboard?.writeText(…)` returns would resolve, and read as a write that worked.
  if (!clipboard) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Tell the backend whether a program drawing in the well should assume a dark
 * background, so a pane can be answered and, if it asked, told when that changes.
 *
 * A question about the terminal rather than the window: under "Always dark" the window
 * is light and the terminal is not, and a TUI told "light" would draw dark text into a
 * dark rectangle.
 *
 * Best-effort. A program that never asked is unaffected, and one that did will ask again.
 */
function reportColorScheme(): void {
  const s = useWorkspace.getState();
  reported = { dark: programsSeeDark(s), own: panesSeeDark(s) };
  void api.colorSchemeSet(reported.dark, reported.own).catch(() => {});
}

/** What the host was last told. Compared with this and not with the store a moment ago: the palette
 *  registry can have changed before the store does. */
let reported: { dark: boolean; own: Record<string, boolean> } | null = null;

function reportSchemeIfMoved(): void {
  const s = useWorkspace.getState();
  const now = { dark: programsSeeDark(s), own: panesSeeDark(s) };
  if (JSON.stringify(now) !== JSON.stringify(reported)) reportColorScheme();
}

/** The panes whose terminal profile names a palette, which can bring a background the other way round. */
function panesSeeDark(s: WorkspaceState): Record<string, boolean> {
  const own: Record<string, boolean> = {};
  for (const pane of Object.values(s.panes)) {
    if (!pane.themeId || !pane.backendId) continue;
    const { background } = findPalette(paneAppearance(s.appearance, s.systemAppearance, pane).paletteId);
    own[pane.backendId] = background ? groundIsDark(background) : terminalIsDark(s.appearance, s.systemAppearance);
  }
  return own;
}

/** The workspace palette's own background where it brings one, else the theme's terminal. */
function programsSeeDark({ appearance, systemAppearance }: WorkspaceState): boolean {
  const { background } = findPalette(appearance.themeId);
  return background ? groundIsDark(background) : terminalIsDark(appearance, systemAppearance);
}

/**
 * The appearance fields a profile puts on a pane, and only the ones it set.
 *
 * Written as absent rather than as null so a pane with no override is the same object
 * shape it was before profiles existed — `paneAppearance` reads absence as "follow the
 * workspace", and a stored `null` would have to mean the same thing in a second place.
 */
function paneOverrides(profile: api.TerminalProfile): Partial<Pane> {
  return {
    ...(profile.theme_id ? { themeId: profile.theme_id } : {}),
    ...(profile.font_family ? { fontFamily: profile.font_family } : {}),
    ...(profile.font_size ? { fontSize: profile.font_size } : {}),
  };
}

/**
 * The appearance a named profile asks for, or nothing when it names none — or when the
 * profile itself is gone, which a restored pane and a deleted profile can both produce.
 *
 * Exported so the restore path and the launch path map a profile onto a pane the same
 * way. Two copies of this mapping would be two chances for a profile to mean something
 * different depending on how the pane was opened.
 */
export function profileAppearance(
  config: api.TerminalProfileConfig | null,
  profileId: string | undefined,
): Partial<Pane> {
  const profile = profileId ? config?.profiles.find((p) => p.id === profileId) : undefined;
  return profile ? paneOverrides(profile) : {};
}

/**
 * A live pane from a saved one, for a launch configuration.
 *
 * Deliberately *not* built through `App.tsx`'s `makePane`, which is the restore path's
 * route and starts from the default terminal profile. A launch configuration named
 * every field itself when it was saved, so taking the current default first and
 * overwriting it would mean a pane opening as the default's shell whenever the
 * configuration named none — and "no program" in a saved pane means the login shell,
 * which is a different answer.
 *
 * What is decided again rather than restored is the appearance, through
 * {@link profileAppearance}: a theme changed since the configuration was written
 * repaints the panes it opens, exactly as it repaints every other pane.
 */
function paneFromSaved(
  saved: SavedPane,
  profiles: api.TerminalProfileConfig | null,
  fallbackCwd: string,
): Pane {
  return {
    id: crypto.randomUUID(),
    title: saved.title,
    ...(saved.name ? { name: saved.name } : {}),
    cwd: saved.cwd || fallbackCwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    // Absent rather than null when the configuration names no program, which is how
    // `pty_spawn` is asked for the user's login shell.
    ...(saved.program ? { program: saved.program, args: saved.args ?? [] } : {}),
    ...(saved.env?.length ? { env: saved.env } : {}),
    ...(saved.variableSet ? { variableSet: saved.variableSet } : {}),
    ...(saved.profileId ? { profileId: saved.profileId } : {}),
    ...profileAppearance(profiles, saved.profileId),
    ...(saved.remote ? { remote: true } : {}),
    ...(saved.command ? { pendingCommand: saved.command } : {}),
    ...(saved.content ? { content: saved.content } : {}),
  };
}

/**
 * The pane a resolved connection becomes. The one place a connection becomes a pane.
 *
 * Everything in it is the host's answer: the command, its arguments, and the one
 * environment entry an `ssh` session needs for a hook on the far side to run at all.
 * The directory is the exception — the host returns none for a session that starts
 * wherever the other end puts you, and the project is what a pane opened any other way
 * falls back to.
 */
function connectionPane(
  spec: api.LaunchSpec,
  title: string,
  remote: boolean,
  fallbackCwd: string,
): Pane {
  return {
    id: crypto.randomUUID(),
    title,
    cwd: spec.cwd ?? fallbackCwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    program: spec.program,
    args: spec.args,
    env: spec.env,
    remote,
    // A connection's title is its alias or the name it was saved under.
    ...(remote ? { sshProfile: title } : {}),
  };
}

/**
 * What a new pane takes from the default terminal profile, when one is set.
 *
 * Everything except the id and the running state, so `makePane` can spread it and keep
 * deciding the directory itself, through {@link newPaneCwd}.
 *
 * Empty when no default is set, which is the same shape a pane had before profiles
 * existed: no program, so `pty_spawn` opens the login shell.
 */
export function defaultPaneFields(
  state: Pick<WorkspaceState, "terminalProfiles" | "defaultTerminalLaunch">,
): Partial<Pane> {
  const id = state.terminalProfiles?.default_profile;
  const launch = state.defaultTerminalLaunch;
  const profile = state.terminalProfiles?.profiles.find((p) => p.id === id);
  if (!id || !launch || !profile) return {};
  return {
    title: profile.name,
    ...(launch.cwd ? { cwd: launch.cwd } : {}),
    ...(launch.program ? { program: launch.program, args: launch.args } : {}),
    ...(launch.env.length > 0 ? { env: launch.env } : {}),
    ...(reachesHost(launch.program) ? { remote: true, sshProfile: profile.name } : {}),
    profileId: profile.id,
    ...paneOverrides(profile),
  };
}

/**
 * Where every pane with a session sits, as the host is told it for a program's banner (#151).
 *
 * Numbered as the window numbers them: a tab's place in the strip, which is what "Go to tab
 * 2" counts, and a pane's place in its tab, which is its header's "pane 1".
 */
export function panePlaces(
  s: Pick<WorkspaceState, "tabs" | "panes" | "spaces">,
): api.PanePlace[] {
  return s.tabs.flatMap((tab, t) =>
    (tab.root ? listPanes(tab.root) : []).flatMap((id, p) => {
      const pane = s.panes[id];
      // Only where the two numbers do not say it: they count every tab of the window (#930).
      const at = tab.aside || tab.space ? placeWords(s, tab, p + 1) : null;
      return pane?.backendId
        ? [
            {
              paneId: pane.backendId,
              tab: t + 1,
              pane: p + 1,
              ...(at ? { at } : {}),
              ...(pane.sshProfile ? { sshProfile: pane.sshProfile } : {}),
              ...(tab.muted ? { muted: true } : {}),
            },
          ]
        : [];
    }),
  );
}

/**
 * Whether a program Tervin is about to start on its own can start an agent, as a function of
 * it. It answers null where the host cannot say, and then any might, so none is run (#434).
 */
async function askWhichMayStart(): Promise<(command: HeldCommand) => boolean | null> {
  const agents = await api
    .agentsOverview()
    .then(({ agent_programs: names }) =>
      // The host always names the ones Tervin ships, so an empty list is no answer.
      names?.length && names.every((name) => typeof name === "string" && name.trim()) ? names : null,
    )
    .catch(() => null);
  return (command) => agents && startsAgent(command, agents);
}

/**
 * The pane a window opens for itself, which nobody pressed for: its program, from the default
 * terminal profile, is held as a restored pane's is (#487).
 */
export async function heldIfAgent(pane: Pane): Promise<Pane> {
  const { program, args = [], ...plain } = pane;
  if (!program) return pane;
  const may = (await askWhichMayStart())({ program, args });
  if (may === false) return pane;
  const held = { ...plain, heldCommand: { program, args }, offerHeld: true };
  // The host could not say, so a later launch asks again and starts it here (#489).
  if (may === null) return { ...held, heldCommand: { program, args, unasked: true }, launchCwd: plain.cwd };
  return held;
}

/**
 * Where a new pane's shell starts when its caller named no directory (spec 051, US1).
 *
 * The one rule for every route that opens a terminal beside or instead of the focused one.
 * The default profile's directory first, because the person chose it for every new
 * terminal. Then the focused pane's, which OSC 7 keeps current, so splitting a pane in
 * `~/src/checkout` means there and not the repository it is in. Not a remote pane's, whose
 * path is on another machine, and not `.`, the placeholder a pane made before the
 * environment answered carries. Then the project root.
 */
export function newPaneCwd(
  state: Pick<
    WorkspaceState,
    | "terminalProfiles"
    | "defaultTerminalLaunch"
    | "tabs"
    | "activeTabId"
    | "panes"
    | "environment"
    | "appearance"
  >,
  /** What is being opened, whose own setting comes first when a person changed it (#982). */
  place: NewPlace = "pane",
): string {
  const focusedId = state.tabs.find((t) => t.id === state.activeTabId)?.activePaneId;
  const focused = focusedId ? state.panes[focusedId] : undefined;
  const here = focused && !focused.remote && focused.cwd !== "." ? focused.cwd : undefined;
  const project = state.environment?.project_root;
  const chosen = chosenFolder(state.appearance, place, {
    focused: here,
    project,
    home: state.environment?.home,
  });
  return chosen ?? defaultPaneFields(state).cwd ?? (here || project) ?? ".";
}

/**
 * What the default profile opens, or null when there is no default.
 *
 * Asked of the host rather than assembled here, for the reason `launchTerminalProfile`
 * asks: `~` is expanded there. A failure is null rather than a notice — this runs
 * behind every read of the set, and a machine that cannot answer would otherwise
 * complain once per refresh about a default the user may never have set.
 */
async function resolveDefaultLaunch(
  config: api.TerminalProfileConfig,
): Promise<api.TerminalLaunch | null> {
  const id = config.default_profile;
  if (!id || !config.profiles.some((p) => p.id === id)) return null;
  try {
    return await api.terminalProfileLaunchSpec(id, null);
  } catch {
    return null;
  }
}

let tabCounter = 0;
const nextTabId = () => `tab-${++tabCounter}`;

/**
 * A short, readable label from arbitrary prompt text.
 *
 * Cuts at a word boundary rather than mid-word, and collapses whitespace so a
 * pasted multi-line prompt does not become a title with newlines in it.
 *
 * Not exported: every caller is in this file — the Thread title, and the two sentences
 * that have to name a held prompt that will not be sent after all.
 */
function summarise(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  // Only respect the boundary if it leaves something substantial, otherwise a
  // single long token would truncate to almost nothing.
  const body = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${body.replace(/[\s,;:.\-]+$/, "")}…`;
}

/**
 * Threads whose held prompt is already on its way to the runtime.
 *
 * `refreshThreadInfo` runs on a 1500ms interval and again the moment the queue changes,
 * so two calls can be in flight over one turn boundary. Without this the second reads a
 * `turn_active` the first has already invalidated and releases a prompt into a turn
 * that has just started — which the runtime answers with the protocol error the queue
 * exists to prevent.
 *
 * Module scope rather than store state, and a `Set` rather than a field, because
 * nothing renders it: it lives exactly as long as one `thread_send` call.
 */
const releasing = new Set<string>();

/** Per Thread, the last `thread_info` request issued and the newest one whose answer was written. */
/** Threads heard from and not known, that the history has been asked about. */
const lookedFor = new Set<string>();
/** Long enough for an announcement on its way to land first. */
const LOOK_AFTER_MS = 1000;

/**
 * Read the history again for a Thread this window hears from and was never told of: one a
 * window before a reload asked for, whose start the host answered to that window (#356). Its
 * row is written before its first event. Once per Thread, or one that was forgotten would be
 * asked for at every event.
 */
function lookFor(threadId: string): void {
  if (lookedFor.has(threadId)) return;
  lookedFor.add(threadId);
  const look = () => {
    const { threads, loadRecentThreads } = useWorkspace.getState();
    if (threads[threadId]) return;
    // It may be this window's own, and that answer says more than the history does.
    if (api.threadStartsUnanswered() > 0) setTimeout(look, LOOK_AFTER_MS);
    else void loadRecentThreads();
  };
  setTimeout(look, LOOK_AFTER_MS);
}

const infoAsked = new Map<string, number>();
const infoApplied = new Map<string, number>();

/**
 * How many prompts have been released to each Thread.
 *
 * Closes the other half of the same race: a `thread_info` answered *after* a release
 * may have been asked before it, and its `turn_active: false` is then a fact about a
 * turn that is over rather than about the one now running. Compared across the await
 * rather than trusted.
 *
 * One entry per Thread that has ever held a prompt in this session, which is fewer than
 * `threads` holds and grows no faster.
 */
const releaseGeneration = new Map<string, number>();

/**
 * Whether a supervisor-driven environment read is in flight, and whether the answer it
 * is carrying was already out of date when it was asked for.
 *
 * The same shape of race as `releaseGeneration` above and closed the same way. A
 * disconnection wakes every pane the supervisor held, so `supervisorChanged` is called
 * once per pane for one event; and a reconnect can land inside the round trip that the
 * disconnection started, which would resolve a "still connected" answer on top of the
 * loss. `stale` is what makes the second case re-read instead of settling on the older
 * of two answers.
 *
 * Module scope rather than store state, and for the reason `releasing` is: nothing
 * renders it, and it is only alive across one `environment` call.
 */
const supervisorRead = { running: false, stale: false };

/**
 * What a Thread read back from disk may claim about itself.
 *
 * Two false answers were reachable here and both shipped. The first kept the stored
 * state, so nine ended Threads sat under **WORKING** reading `starting`. The second
 * mapped everything non-terminal to `failed`, which is a different false claim — they
 * did not fail, and one of them was a pane session sitting at `idle`.
 *
 * The truth is narrower than either: **it ended, and this row does not know how.** The
 * stored column is only what was last written to it, and until `set_thread_state`
 * landed nothing wrote it after `starting` — so a Thread that ran for an hour and
 * finished cleanly still says `starting` on disk. `idle` is the vocabulary's word for
 * that and groups under *idle or unknown*, which is exactly the claim being made.
 *
 * A terminal state is believed, because both bugs only ever left a row *behind* its true
 * state and never past it. And opening the Thread settles it properly:
 * `openStoredThread` reads `lastThreadState` off the event stream, which is the real
 * answer rather than a column.
 */
function storedDeckState(stored: api.ThreadState): api.ThreadState {
  const group = deckGroup(stored);
  // `unknown` is what is written of an agent that was lost (#911), and no later than what it was.
  return group === "done" || group === "failed" || stored === "unknown" ? stored : "idle";
}

/**
 * A delivered bucket in front of the row's events, less what the row already holds: an open's
 * history read can install a held event before the registration delivers it (#414).
 */
function withHeldFirst(held: HeldThreadEvents | null, events: api.TervinEvent[]): api.TervinEvent[] {
  const on = new Set(events.map((e) => e.id));
  return [...(held?.events ?? []).filter((e) => !on.has(e.id)), ...events];
}

/**
 * The reads of the pending list, in the order they were asked, and the requests an answer ended.
 *
 * Reads overlap: a permission event asks for one while an answer's own is out. `ended` holds the
 * last read asked for before that id's answer, so only a read older than the answer is not
 * believed about it, and the engine is believed about everything after.
 */
const approvalReads = { asked: 0, applied: 0, ended: new Map<string, number>() };

/**
 * The host's words that mean it no longer holds the request: each took it out of the engine's
 * pending set, or found it gone. Any other word leaves it waiting.
 */
const ENDS_A_REQUEST = new Set(["approved", "denied", "re_evaluate", "undelivered", "unknown"]);

/**
 * The pending list without a request the host said is over (spec 037 US4.2).
 *
 * Applied with the answer and not left to the read that follows, because that read can fail,
 * and the request then stayed on screen offering decisions about something already decided.
 */
function withoutEnded(s: WorkspaceState, requestId: string, result: string): Partial<WorkspaceState> {
  if (!ENDS_A_REQUEST.has(result)) return {};
  approvalReads.ended.set(requestId, approvalReads.asked);
  return { pendingApprovals: s.pendingApprovals.filter((r) => r.id !== requestId) };
}

/** The held map without one id, for a bucket that has just been delivered. */
function withoutHeld(
  map: Record<string, HeldThreadEvents>,
  threadId: string,
): Record<string, HeldThreadEvents> {
  const rest = { ...map };
  delete rest[threadId];
  return rest;
}

/**
 * Put a Thread's bucket back, evicting the oldest if that takes the map past its bound.
 *
 * The eviction is the one loss here that cannot be reported against a Thread — the
 * window never learned a title, a runtime or a directory for it — so it is said on the
 * rail at the moment it happens, in a sentence that names {@link MAX_HELD_THREADS} and
 * no count. That is deliberate: `notices` de-duplicates on exact text, so a run of
 * evictions collapses into the one row that is true of all of them, where a sentence
 * carrying a number would stack a row per eviction on top of whatever the reader was
 * already being told.
 */
function putHeld(
  s: WorkspaceState,
  threadId: string,
  next: HeldThreadEvents,
): Partial<WorkspaceState> {
  const heldThreadEvents = { ...s.heldThreadEvents, [threadId]: next };
  const ids = Object.keys(heldThreadEvents);
  if (ids.length <= MAX_HELD_THREADS) return { heldThreadEvents };
  // Insertion order, which for a key that is not an array index — a Thread id is `thr_`
  // and a hex string — is the order it was first written. `ids[0]` is never the id being
  // written now: either it was already in the map, in which case the spread kept its
  // place and the map did not grow past the bound at all, or it is new and therefore
  // last.
  const oldest = ids[0]!;
  delete heldThreadEvents[oldest];
  const said = t("thread.held.evicted", { max: MAX_HELD_THREADS });
  return {
    heldThreadEvents,
    notices: s.notices.includes(said) ? s.notices : [...s.notices, said],
  };
}

/**
 * How many points of a Thread's token series are kept.
 *
 * The design draws this line 40px wide and the Glow stat chip draws its own at 60, so 60
 * points is one point per pixel at the widest a sparkline is ever painted in this product.
 * Past that the shape stops changing, since two samples land on one column, and what grows
 * instead is an array that lives as long as the window: an agent left running overnight
 * emits a `cost.updated` per turn, and nothing else would ever drop them.
 *
 * The oldest go, because a sparkline is the recent shape by definition.
 */
const COST_SERIES_POINTS = 60;

/**
 * What a heartbeat restates, as the key its readers fold it by, or null for any other event.
 *
 * `reasoning.progress` is a running token count the runtime restates several times a second
 * (381 in one turn of the session the Thread panel was modelled from), and
 * `subagent.progress` is the same for one `Task` call. Together they were most of a long
 * Thread's events, and the only thing growing without a person doing anything (#164).
 */
function heartbeatKey(event: api.TervinEvent): string | null {
  if (event.payload.type === "reasoning.progress") return "reasoning";
  if (event.payload.type === "subagent.progress") {
    return `subagent:${String(event.payload.tool_use_id ?? "")}`;
  }
  return null;
}

/**
 * A Thread's events with `event` appended, and the heartbeat it restates dropped.
 *
 * Of each heartbeat key only the first and the newest are kept, which bounds the class at two
 * events per key instead of a count cap, and is invisible to every reader rather than to most:
 * the Thread panel folds a key to its newest event (the reasoning meter, the live subagents,
 * both cleared by events that are never dropped, and a dropped heartbeat always has a newer one
 * of its key after it); Fleet reads a subagent's first event for its node and its time; the
 * timeline filters heartbeats out; and nothing counts them. A count cap was weighed and not
 * taken for these (spec 037 plan.md D6): it drops tool calls, plans and cost reports that
 * Fleet, Usage and Specs derive from the whole list. {@link withinCap} caps the rest. The Activity card's newest rows show what happened
 * rather than a column of restated counts.
 */
function withEvent(events: api.TervinEvent[], event: api.TervinEvent): api.TervinEvent[] {
  const key = heartbeatKey(event);
  // The newest of this key, then whether an older one (the first) is still before it.
  let newest = -1;
  for (let i = events.length - 1; key !== null && i >= 0; i--) {
    if (heartbeatKey(events[i]!) !== key) continue;
    if (newest < 0) {
      newest = i;
      continue;
    }
    return [...events.slice(0, newest), ...events.slice(newest + 1), event];
  }
  return [...events, event];
}

/**
 * How many of a Thread's newest events are held whole, live or read back.
 *
 * Five thousand because it is the host's own ceiling: `thread_events` clamps any larger
 * request to it (`crates/tervin-app/src/commands.rs`), so asking for more would read no more.
 */
export const STORED_THREAD_EVENTS = 5000;

/**
 * The kinds left out of a Thread once they are older than its newest {@link STORED_THREAD_EVENTS}.
 *
 * A list of what may go rather than of what stays, so a kind nobody has thought about is held.
 * Requests, plans, tool calls, prompts, cost reports and state changes are not on it, because
 * the waiting count, Graph, Specs and Usage derive from the whole list. What is on it the
 * timeline draws and can ask for again; {@link withinCap} says which few of them stay.
 *
 * shortcut: a run of nothing but tool calls still grows, as it did; bound those when Graph can
 * draw a run it does not hold whole.
 */
const MAY_OMIT: ReadonlySet<string> = new Set([
  "agent.message",
  "command.proposed",
  "command.started",
  "command.output",
  "command.completed",
  "context.attached",
  "diagnostic.detected",
  "runtime.unclassified",
]);

/** The newest thing the agent said, which is what a card says it is waiting on you about. */
const isSaid = (event: api.TervinEvent) =>
  event.payload.type === "agent.message" && event.payload.is_reasoning !== true;

/**
 * `events` with the older ones that may go left out, how many went, and the first event after
 * the newest of them, counting what `gap` already named.
 *
 * Heartbeats are not counted towards the cap, as `Store::thread_page` does not count them. The
 * events a view reads stay whatever their kind: the first, which is when the Thread began; the
 * newest thing the agent said; one just before a `file.read`, which tells a read that happened
 * from one that was only asked for; and one the host could not store, which nothing could bring
 * back.
 */
function withinCap(
  events: api.TervinEvent[],
  gap: string | null = null,
): { events: api.TervinEvent[]; omitted: number; before: string | null } {
  if (events.length <= STORED_THREAD_EVENTS) return { events, omitted: 0, before: gap };
  let newest = events.length;
  for (let held = 0; newest > 0 && held < STORED_THREAD_EVENTS; ) {
    newest -= 1;
    if (heartbeatKey(events[newest]!) === null) held += 1;
  }
  const said = events.map(isSaid).lastIndexOf(true);
  let last = -1;
  const kept = events.filter((event, i) => {
    if (i === 0 || i >= newest || i === said || event.unstored || !MAY_OMIT.has(event.payload.type)) return true;
    if (events[i + 1]?.payload.type === "file.read") return true;
    last = i;
    return false;
  });
  if (last < 0) return { events, omitted: 0, before: gap };
  // Never a heartbeat, which the next one folds away: whoever asks for what is older has to find
  // this one still held. And never one older than a gap already there, whose newer half would
  // then not be asked for.
  const after = events.findIndex((e, i) => i > last && heartbeatKey(e) === null);
  const known = gap === null ? -1 : events.findIndex((e) => e.id === gap);
  return { events: kept, omitted: events.length - kept.length, before: events[Math.max(after, known)]!.id };
}

/**
 * A Thread's event fields from a stored page and what this window heard beside it.
 *
 * What was heard goes after the page only if it is newer than it. An event the page does not have
 * is otherwise one it left out, and would come back as the newest thing that happened. The heard
 * ones the page does have say where it ends; with none of those, the clock does. One the host
 * could not store is in no page, and goes back where it was heard.
 */
function fromPage(page: api.ThreadPage, heard: api.TervinEvent[]) {
  const read = new Set(page.events.map((e) => e.id));
  const end = page.events[page.events.length - 1]?.ts ?? "";
  let edge = heard.map((e) => read.has(e.id)).lastIndexOf(true) + 1;
  if (edge === 0) edge = heard.findIndex((e) => !(Date.parse(e.ts) < Date.parse(end)));
  if (edge < 0) edge = page.events.length === 0 ? 0 : heard.length;
  const later = heard.slice(edge);
  const events = [...page.events, ...later];
  heard.slice(0, edge).forEach((event, i) => {
    if (!event.unstored || read.has(event.id)) return;
    const next = heard.slice(i + 1).find((e) => read.has(e.id));
    const at = next ? events.findIndex((e) => e.id === next.id) : events.length - later.length;
    events.splice(at, 0, event);
  });
  const held = withinCap(events, page.before);
  return {
    events: held.events,
    eventsCut: page.cut,
    eventsOmitted: page.omitted + held.omitted,
    eventsBefore: held.before,
    eventsUnreadable: page.unreadable,
  };
}

/**
 * Whether a row's stored events are in memory. A row this window started has seen every
 * event since; a read-back row's live events are only the newest, so it counts once a read
 * has set `eventsCut` (#395). The open path and the Graph's preload both ask this.
 */
export function historyRead(thread: ThreadView): boolean {
  return !(thread.storedOnly || thread.olderUnread) || thread.eventsCut !== undefined;
}

/**
 * Every token field a `cost.updated` snapshot carried, added up, or null where it carried
 * none.
 *
 * The four field names and the argument for summing them are `App.tsx`'s `railCost`, which
 * is where they are explained: the four are disjoint by contract, and the contract lives on
 * `CostSnapshot` in `tervin-core` rather than on either reader. This is a second reader and
 * not a second decision: it is here rather than imported because `App.tsx` imports this
 * module, so the arrow only goes one way.
 *
 * Null rather than zero when the snapshot has no token field at all. A runtime that priced
 * the work without counting tokens has reported money, not a zero token count, and a series
 * of zeroes drawn from that would be a measurement nobody took.
 */
function tokensInSnapshot(payload: Record<string, unknown>): number | null {
  const value = (payload as { snapshot?: unknown }).snapshot;
  if (!value || typeof value !== "object") return null;
  const snapshot = value as Record<string, unknown>;
  let total: number | null = null;
  for (const key of ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"]) {
    const field = snapshot[key];
    if (typeof field !== "number" || !Number.isFinite(field)) continue;
    total = (total ?? 0) + field;
  }
  return total;
}

/** Whether a snapshot counts one turn alone, as a local model's does, by its own word. */
function countsOneTurn(payload: Record<string, unknown>): boolean {
  return (payload as { snapshot?: { token_scope?: unknown } | null }).snapshot?.token_scope === "turn";
}

/**
 * The token total of the newest cumulative `cost.updated` already on a Thread, or null where
 * it has none.
 *
 * Backwards and stopping at the first one: what the next one adds is the difference against
 * the one before it, and the one before it is the last event of this kind rather than the
 * last event.
 */
function previousTokens(events: api.TervinEvent[]): number | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event?.payload.type !== "cost.updated" || countsOneTurn(event.payload)) continue;
    return tokensInSnapshot(event.payload);
  }
  return null;
}

/**
 * The Thread's series with this snapshot's contribution on the end.
 *
 * Returns the map unchanged when the snapshot reported no tokens, which is what keeps an
 * absent key meaning *nothing was reported*. A turn's own count is its contribution whole.
 * Any other is a difference, clamped at zero: a runtime that counts turns and does not say so
 * makes it negative, and a negative point in a series drawn as a rate is a picture of tokens
 * being given back.
 */
function withCostPoint(
  points: Record<string, CostPoint[]>,
  threadId: string,
  events: api.TervinEvent[],
  event: api.TervinEvent,
): { costPoints: Record<string, CostPoint[]> } | null {
  const total = tokensInSnapshot(event.payload);
  if (total === null) return null;
  const before = countsOneTurn(event.payload) ? null : previousTokens(events);
  const delta = Math.max(0, total - (before ?? 0));
  // The event's own clock rather than the window's. A reading is timed by when the
  // runtime said it, and `Date.now()` here would time it by when this window happened to
  // process it — which is the same number on a live Thread and a different one entirely
  // for a batch of held events released at once.
  //
  // Unparseable stays `NaN` and keeps its slot; see {@link CostPoint.at}.
  const kept = [...(points[threadId] ?? []), { delta, at: Date.parse(event.ts) }].slice(
    -COST_SERIES_POINTS,
  );
  return { costPoints: { ...points, [threadId]: kept } };
}

/** Hold an event for a Thread the window has not been told about yet. */
function holdThreadEvent(
  s: WorkspaceState,
  threadId: string,
  event: api.TervinEvent,
): Partial<WorkspaceState> {
  const held = s.heldThreadEvents[threadId] ?? { events: [], overCap: 0, state: null };
  // The newest is what does not fit. See {@link MAX_HELD_EVENTS_PER_THREAD}: the events
  // worth holding are the first ones, so making room by dropping them would discard
  // exactly what the race takes.
  return putHeld(
    s,
    threadId,
    held.events.length >= MAX_HELD_EVENTS_PER_THREAD
      ? { ...held, overCap: held.overCap + 1 }
      : { ...held, events: [...held.events, event] },
  );
}

/** Hold the state announced for a Thread the window has not been told about yet. */
function holdThreadState(
  s: WorkspaceState,
  threadId: string,
  state: api.ThreadState,
): Partial<WorkspaceState> {
  const held = s.heldThreadEvents[threadId] ?? { events: [], overCap: 0, state: null };
  // Only the last one is kept. A state is a value and not a record of what happened —
  // the events carry that — so an intermediate state that nothing ever drew is not
  // something the window is missing.
  return putHeld(s, threadId, { ...held, state });
}

/**
 * Finish delivering a bucket: say what did not fit, and apply the state that was
 * announced while the window had nowhere to put it.
 *
 * Called by both registration paths after the events themselves have been written, and
 * deliberately outside the `set` that writes them: `setThreadState` is the one path that
 * withdraws a stale root move and releases a queued prompt, and a state applied by hand
 * here would be the second writer of a value with two side effects behind it.
 *
 * The held state is always the newer of the two. `upsertThread`'s caller writes
 * `starting`, which is what the response that created the Thread said; `observeThread`'s
 * comes from an observation the host emits *before* the events. Either way what was held
 * was announced by a running agent after that, which is why it wins.
 */
function reportHeld(
  store: WorkspaceState & WorkspaceActions,
  held: HeldThreadEvents,
  threadId: string,
  title: string,
): void {
  if (held.overCap > 0) {
    store.pushNotice(t("thread.held.overCap", { count: held.overCap, title }));
  }
  if (held.state) store.setThreadState(threadId, held.state);
}

/**
 * The line a proposed plan writes into the notice rail.
 *
 * It names no chord: Specs is a view of Board since spec 048 and has none. The plan is
 * also a row in the sidebar's waiting slot, which is where a click reaches it.
 */
export function planReadyNotice(): string {
  return t("app.notice.planReady");
}

/** Connections that ended before this window held them, by id: see `handleTmuxCcEvent`. */
export const endedUnheld = new Map<string, Extract<api.TmuxCcEvent, { kind: "ended" }>>();

export const useWorkspace = create<WorkspaceState & WorkspaceActions & ToastSlice>(settled((set, get) => ({
  // The toast list, its clock and the two pointer controls, spread in rather than written
  // out. `lib/toasts.ts` owns them, and it is deliberately not the same list as `notices`
  // below: a notice is a *condition* and de-duplicates on its text, a toast is an *event*
  // and two identical ones are two things that happened. `ToastHost` draws both, which is
  // why there is one live region and not two.
  ...createToastSlice(set, get),
  // Terminal, not Board: a launch lands on a prompt. It opened on Board from phase 3
  // until the owner asked for the well first, and the Board is one chord away.
  //
  // **This is every launch, not only a first one.** No surface is persisted: `session.ts`'s
  // `SnapshotSource` has no `surface` field, and `restoreSession` writes `tabs`, `panes`,
  // `activeTabId` and `broadcast` and nothing else. So somebody who spent yesterday in the
  // Ledger starts in the Terminal tomorrow. Whether the surface should be remembered is a
  // decision nobody has taken; what this comment must not do is describe a restore that
  // no code performs.
  surface: "terminal",
  listColumnWidth: 320,
  // Unified until the user says otherwise, and unified is also what an unreadable
  // stored value falls back to: it is the rendering that fits a narrow column, so a
  // profile whose setting cannot be read is not left with a two-column diff on a
  // laptop.
  // Closed on a fresh workspace, which is Paper Chrome's "Terminal First" mode: the
  // first thing anyone sees is the terminal at full width, and the inspector is asked
  // for. A column that arrives before there is a Thread to put in it would be 330px of
  // empty state beside the only thing on screen that does anything.
  inspectorOpen: false,
  railExpanded: true,
  // Both closed by default since spec 048's phase 3 (T054): the terminal is the main
  // thing, and with both open at the default window the well holds 60 columns
  // (`columns.test.ts`). Each is one palette row or one chevron away, and a choice to open
  // one is remembered.
  threadsColumnOpen: false,
  graphDockOpen: false,
  repositoryColumnOpen: false,
  agentsPanelPinned: false,
  agentsPanelForceClosed: false,
  boardView: "tasks",
  wantedSpec: null,
  wantedRequests: false,
  newTaskFrom: null,
  noticeBlocks: {},
  historyView: "commands",
  wantedRun: null,
  reviewView: "changes",
  reviewAt: { root: null, path: null },
  graphView: "agents",
  codeMaps: {},
  codeMapShown: null,
  codeMapGeneration: 0,
  fleetView: "trace",
  fleetSelection: null,
  agentsRoleFilter: null,
  hiddenWaiting: [],
  fleetReplay: null,
  // False until `App` has measured the window, which it does in the same effect that
  // installs the resize listener rather than a frame later — so the first paint after
  // startup already knows whether the column fits.
  inspectorForceClosed: false,
  inspectorPin: null,
  reviewFile: null,
  historyHost: null,
  historyQuery: null,
  historyBlockId: null,
  paletteOpen: false,
  renamingPaneId: null,
  searchOpen: false,
  universalSearchOpen: false,
  connectionsOpen: false,
  tmuxConnections: {},
  savedCommandsOpen: false,
  savedPromptsOpen: false,
  webPageOpen: false,
  keptSignIns: null,
  hostText: null,
  workspaceDirOpen: false,
  workflowsOpen: false,
  workflowFocus: null,
  notebooksOpen: false,
  notebookFocus: null,
  markdownFile: null,
  markdownLine: null,
  openFiles: [],
  commandHistoryOpen: false,
  describeCommandOpen: false,
  commandFile: null,
  tabTemplate: null,
  settingsPage: null,
  directoryJumpOpen: false,
  pasteHistoryOpen: false,
  completionMenu: null,
  referenceOpen: false,
  welcomeOpen: false,
  profileMenuOpen: false,
  bootstrapped: false,
  sessionUnread: false,

  tabs: [],
  panes: {},
  activeTabId: null,
  spaces: [],
  fronts: {},
  columnViews: {},
  pendingClose: null,
  pendingCopy: null,
  recentlyClosed: [],
  broadcast: null,

  appearance: DEFAULT_APPEARANCE,
  spokenLanguage: "en",
  ghostty: GHOSTTY_OFF,
  disclosure: DEFAULT_DISCLOSURE,
  customPalettes: [],
  extensions: [],
  extensionPalettes: [],
  terminalProfiles: null,
  defaultTerminalLaunch: null,
  layouts: null,
  systemAppearance: null,
  environment: null,
  projectSwitches: 0,
  followedCwd: null,
  rootMoveNotice: null,
  workspaceDir: null,
  gitStatus: null,
  gitReads: 0,
  blocks: [],
  blockFilter: { limit: 200 },
  blockDiagnostics: {},
  blockCheckpoints: {},
  runningBlocks: {},
  finishedBlocks: {},
  clipboardRequests: [],
  clipboardAllowedHosts: [],
  clipboardReads: [],
  clipboardReadHosts: [],
  keybindings: {},
  settingsHistory: null,
  customKeybindings: [],
  pendingKeyPrefix: null,
  recordingBinding: null,
  agents: null,
  agentsDiscovery: null,
  agentsUnclassified: null,
  activeModel: "",
  activeEffort: "",
  activeMode: "",
  activeCwd: null,
  activeProfileId: null,
  profileChosenByUser: false,

  tasks: [],

  threads: {},
  heldThreadEvents: {},
  costPoints: {},
  activeThreadId: null,
  queuedPrompts: {},
  composerDrafts: {},
  handoffWindow: null,

  pendingApprovals: [],
  deferredApprovalId: null,
  lastApprovalAnswer: null,
  rulesAdded: 0,
  stepRun: null,
  workflowRuns: {},
  pendingHandoff: null,
  preparedHandoff: null,
  returnPlace: null,
  stagedAttachments: [],
  paneAttachments: {},
  connections: null,
  notices: [],
  threadsLoaded: "pending",
  triggerFires: {},
  logLines: [],
  logAppended: 0,
  unseenLogErrors: 0,
  failedDelivery: null,
  dismissedNotices: [],

  // ---------------------------------------------------------------- layout

  setSurface: (surface) =>
    // `returnPlace: null` because this is the user moving of their own accord, and a way
    // back to a pane still on offer three surfaces later is furniture. The two reveals
    // below go through the same helper and then write their slot, so the clear is the
    // default and keeping it is the deliberate act.
    set((s) => ({
      ...surfaceMove(s, surface),
      returnPlace: null,
      // Every route to Review is a route to what changed, except the one that names a view.
      ...(surface === "review" ? { reviewView: "changes" as const } : {}),
    })),

  setListColumnWidth: (width) => {
    // Clamped so a drag can never leave the list unusable or the detail pane
    // squeezed out; persisted because a layout that resets on restart is worse
    // than one that cannot be adjusted.
    const clamped = Math.max(220, Math.min(width, 640));
    set({ listColumnWidth: clamped });
    // Swallowed for the reason the diff rendering below is, written out here because
    // this was the one settings write in the file with no account of its own: the
    // column on screen has already moved, and the only thing a failed write costs is
    // the memory of it after a restart.
    void api.settingsSet("listColumnWidth", String(clamped)).catch(() => {});
  },

  setInspectorOpen: (inspectorOpen) => {
    set({ inspectorOpen });
    // Persisted, and a failed write is swallowed: the column on screen already moved,
    // and only the memory of it is lost.
    void api
      .settingsSet(INSPECTOR_OPEN_KEY, inspectorOpen ? "true" : "false")
      .catch(() => {});
  },

  setRailExpanded: (railExpanded) => {
    set({ railExpanded });
    // Swallowed for the reason the inspector's is: the rail on screen has already moved,
    // and a failed write costs only the memory of it after a restart.
    void api.settingsSet(RAIL_EXPANDED_KEY, railExpanded ? "true" : "false").catch(() => {});
  },

  setRepositoryColumn: (repositoryColumnOpen) => set({ repositoryColumnOpen }),
  setAgentsPanel: (agentsPanelPinned) => {
    set({ agentsPanelPinned });
    // Swallowed for the reason the inspector's is: the panel on screen has already moved.
    void api
      .settingsSet(AGENTS_PANEL_PINNED_KEY, agentsPanelPinned ? "true" : "false")
      .catch(() => {});
  },
  setAgentsPanelForceClosed: (forced) => {
    // Guarded like `setInspectorForceClosed`: `resize` fires once per pixel of a drag.
    if (get().agentsPanelForceClosed === forced) return;
    set({ agentsPanelForceClosed: forced });
  },

  setTerminalColumn: (column, open) =>
    set(column === "threads" ? { threadsColumnOpen: open } : { graphDockOpen: open }),

  showWaiting: (item) => {
    const state = get();
    if (item.paneId !== null && state.panes[item.paneId]) {
      // The route ⌥⌘U takes: the pane, then the surface it is drawn on.
      state.setActivePane(item.paneId);
      state.setSurface("terminal");
    } else if (item.kind === "plan") {
      state.showBoard("specs");
    } else if (item.from === "verdict") {
      state.setSurface("review");
    } else {
      if (!onAgents(state, item.threadId)) state.setAgentsRoleFilter(null);
      state.setSurface("agents");
    }
  },

  showBoard: (boardView) => {
    get().setSurface("board");
    set({ boardView });
  },

  showSpec: (specId) => {
    get().showBoard("specs");
    set({ wantedSpec: specId });
  },

  specShown: () => set({ wantedSpec: null }),

  showRequests: () => {
    get().setSurface("diagnostics");
    set({ wantedRequests: true });
  },
  requestsShown: () => set({ wantedRequests: false }),

  showNewTask: (newTaskFrom) => {
    get().showBoard("tasks");
    set({ newTaskFrom });
  },

  newTaskShown: () => set({ newTaskFrom: null }),

  showHistory: (historyView) => {
    get().setSurface("history");
    set({ historyView });
  },

  showRun: (wantedRun) => {
    get().showHistory("runs");
    set({ wantedRun });
  },

  runShown: () => set({ wantedRun: null }),

  showBlock: (block) => {
    get().showHistory("commands");
    set({ historyQuery: block.command, historyBlockId: block.id });
  },

  noteCheckpoint: (checkpoint) =>
    set((s) => ({
      blockCheckpoints: Object.fromEntries(
        [...Object.entries(s.blockCheckpoints), [checkpoint.block_id, checkpoint] as const].slice(-MAX_CHECKPOINTS),
      ),
    })),

  dropCheckpoints: (threadId) =>
    set((s) => ({
      blockCheckpoints: Object.fromEntries(
        Object.entries(s.blockCheckpoints).filter(([, checkpoint]) => checkpoint.thread_id !== threadId),
      ),
    })),

  showReview: (reviewView, reviewAt = { root: null, path: null }) => {
    get().setSurface("review");
    set({ reviewView, reviewAt });
  },

  showGraph: (graphView) => {
    get().setSurface("graph");
    set({ graphView });
  },

  keepCodeMap: (map, asked) =>
    set((s) =>
      s.codeMapGeneration === asked.generation && map.root === asked.root
        ? { codeMaps: { ...s.codeMaps, [map.source]: map }, codeMapShown: map.source }
        : {},
    ),
  showCodeMap: (codeMapShown) => set({ codeMapShown }),

  replayThread: (thread) => {
    set({ fleetReplay: { thread }, activeThreadId: thread, fleetView: "trace", fleetSelection: null });
    get().showGraph("agents");
    get().pushToast({ text: t("graph.replay.toast"), tone: "info" });
  },
  endReplay: () => set({ fleetReplay: null }),

  setFleetView: (fleetView) => set({ fleetView, fleetSelection: null }),
  setFleetSelection: (fleetSelection) => set({ fleetSelection }),
  setAgentsRoleFilter: (agentsRoleFilter) => set({ agentsRoleFilter }),

  toggleInspector: () => {
    const state = get();
    // Said rather than done, which is the half of spec 15.4 the v3 build gets wrong:
    // there, `⌘B` on a surface with no inspector changes a label and nothing else. The
    // sentence names the surfaces where it does work rather than a chord, because a
    // chord written into a sentence goes stale the moment somebody rebinds it.
    //
    // The surface is asked about first even when both are true. It is the durable half:
    // widening the window will not put an inspector beside the Agents surface, and the
    // reader is better served by the reason that survives the resize.
    if (state.surface === "agents") {
      state.pushNotice(NO_INSPECTOR_ON_AGENTS());
      return;
    }
    if (state.inspectorForceClosed) {
      state.pushNotice(TOO_NARROW_FOR_INSPECTOR());
      return;
    }
    state.setInspectorOpen(!state.inspectorOpen);
  },

  applyLayoutMode: (mode) => {
    const state = get();
    state.setSurface(mode.surface);
    // `setInspectorOpen` rather than `toggleInspector`: a mode names the state it wants
    // rather than flipping whatever is there, and it goes through the persisting setter
    // so a mode's choice survives a restart exactly as pressing `⌘B` does. The surface
    // where the toggle refuses is the one mode that names no inspector state at all.
    if (mode.inspector !== null) state.setInspectorOpen(mode.inspector);
    // A mode whose hint promises an open inspector, in a window too narrow to draw one,
    // has delivered half of what its own row said. The preference is still recorded and
    // the column still arrives when the window grows — but half a mode arriving in
    // silence is the failure this spec exists to remove, so it says which half.
    if (mode.inspector === true && state.inspectorForceClosed) {
      state.pushNotice(TOO_NARROW_FOR_INSPECTOR());
    }
    // `inspectorPin` is deliberately untouched. A mode is an arrangement of zones, not a
    // choice of subject, and clearing the pin would silently drop the Thread somebody
    // froze the panel on to go and look at something else.
  },

  setInspectorForceClosed: (forced) => {
    // Guarded rather than written straight through. `resize` fires once per pixel of a
    // window drag and this store has no selectors — every write re-renders the whole
    // shell, terminal panes included — while the answer itself changes at most twice in
    // a drag across the threshold.
    if (get().inspectorForceClosed === forced) return;
    set({ inspectorForceClosed: forced });
  },

  setInspectorPin: (inspectorPin) => set({ inspectorPin }),

  deferApproval: (deferredApprovalId) => set({ deferredApprovalId }),

  setReviewFile: (reviewFile) => set({ reviewFile }),
  setHistoryHost: (historyHost) => set({ historyHost }),
  setHistoryBlock: (historyBlockId) => set({ historyBlockId }),

  setPalette: (paletteOpen) => set({ paletteOpen }),
  setRenamingPane: (renamingPaneId) => set({ renamingPaneId }),

  setSearch: (searchOpen) => set({ searchOpen }),
  setUniversalSearch: (universalSearchOpen) => set({ universalSearchOpen }),
  setConnections: (connectionsOpen) => set({ connectionsOpen }),
  setSavedCommands: (savedCommandsOpen) => set({ savedCommandsOpen }),
  setSavedPrompts: (savedPromptsOpen) => set({ savedPromptsOpen }),
  setWebPage: (webPageOpen) => set({ webPageOpen }),
  setWorkspaceDirOpen: (workspaceDirOpen) => set({ workspaceDirOpen }),

  // The focus travels with the panel and is dropped when it closes, so a workflow named
  // once from the palette cannot decide what a later open — from the palette's own panel
  // row, or from anywhere else — puts on screen.
  setWorkflowsOpen: (workflowsOpen, focus = null) =>
    set({ workflowsOpen, workflowFocus: workflowsOpen ? focus : null }),
  setNotebooksOpen: (notebooksOpen, focus = null) =>
    set({ notebooksOpen, notebookFocus: notebooksOpen ? focus : null }),
  setMarkdownFile: (path, line) =>
    set((state) => {
      // Closing takes the set with it, for the reason `openFiles` carries: an open file
      // nobody is looking at is a file the host would go on watching.
      if (path === null) return { markdownFile: null, markdownLine: null, openFiles: [] };
      return {
        markdownFile: path,
        // A new object each time, so opening the same line again goes there again.
        markdownLine: line === undefined ? null : { path, line },
        openFiles: state.openFiles.includes(path) ? state.openFiles : [...state.openFiles, path],
      };
    }),
  closeFile: (path) =>
    set((state) => {
      const at = state.openFiles.indexOf(path);
      if (at === -1) return {};
      const openFiles = state.openFiles.filter((p) => p !== path);
      if (openFiles.length === 0) return { markdownFile: null, openFiles };
      // Only the selection moves, and only when the file that closed was the selected
      // one: closing a tab that is not on screen must not change what is.
      if (state.markdownFile !== path) return { openFiles };
      return { markdownFile: openFiles[Math.max(0, at - 1)]!, openFiles };
    }),
  setCommandHistory: (commandHistoryOpen) => set({ commandHistoryOpen }),
  setDescribeCommand: (describeCommandOpen) => set({ describeCommandOpen }),
  setDirectoryJump: (directoryJumpOpen) => set({ directoryJumpOpen }),
  setPasteHistory: (pasteHistoryOpen) => set({ pasteHistoryOpen }),
  setCompletionMenu: (completionMenu) => set({ completionMenu }),
  setReference: (referenceOpen) => set({ referenceOpen }),
  setWelcome: (welcomeOpen) => set({ welcomeOpen }),
  setProfileMenu: (profileMenuOpen) => set({ profileMenuOpen }),

  markBootstrapped: () => set({ bootstrapped: true }),
  setHandoff: (pendingHandoff) =>
    // See the declaration: text arriving drops the record, an emptied slot does not.
    set(pendingHandoff === null ? { pendingHandoff } : { pendingHandoff, preparedHandoff: null }),

  // Every field at once. See the declaration for why a briefing cannot stay with the
  // Thread it summarises, and `preparedHandoff` for why its record is kept beside it
  // rather than read back out of the words.
  // Sending is not here and does not need to be: the composer empties its own draft as
  // the prompt goes, and an empty draft is what `setComposerDraft` reads as "there is no
  // briefing in this box any more". One rule with one writer, rather than a second call
  // at every site that sends.
  prepareHandoff: (pendingHandoff, prepared = null) =>
    set({ pendingHandoff, preparedHandoff: prepared, activeThreadId: null }),

  // ------------------------------------------------------------------ panes

  forgetSession: () =>
    deleteSession(async () => {
      if (get().appearance.restoreSession) return;
      try {
        await deleteSavedSession();
        get().pushNotice(t("settings.notice.sessionDeleted"));
      } catch (e) {
        get().pushNotice(t("settings.notice.sessionNotDeleted", { reason: describeError(e) }));
      }
    }),

  saveSession: async (serialisePane, onSaved) => {
    // Nothing is written until startup has said what this window holds, and this is the
    // only guard that covers both writers: the debounced effect in `App.tsx` and the
    // `pagehide` flush beside it.
    //
    // The bug it closes. `App`'s startup chain loads the appearance, waits on seven IPC
    // refreshes, and only then restores the session; the save is debounced 1200ms behind
    // a change to the layout, and the layout changes when the store initialises. On a
    // debug build the chain is slower than the debounce, so the timer fired while `tabs`
    // was still empty, `buildSnapshot` described an empty window, and that was written
    // over `last-session` — which `restoreSession`, a moment later, then read and
    // correctly found nothing in. The window opened one fresh pane in the project root
    // and said nothing, because from its point of view there was nothing to say. The
    // user's panes were gone, and a save is what deleted them.
    //
    // Refusing an *empty* snapshot would have been the smaller change and the wrong one:
    // closing the last tab is a state `closeTab` calls "the empty state, not a broken
    // one", and a window left that way has to come back that way.
    if (!get().bootstrapped) return;
    if (!get().appearance.restoreSession) {
      // Switched off: forget what was already saved rather than leaving a stale layout
      // and old terminal output on disk indefinitely. Not said: `forgetSession` is the
      // delete somebody asked for, and this is each later try.
      await deleteSession(async () => {
        if (!get().appearance.restoreSession) await deleteSavedSession().catch(() => {});
      });
      return;
    }
    await saveAfterDelete(async () => {
      const state = get();
      // It may have been switched off while this waited.
      if (!state.appearance.restoreSession || state.sessionUnread) return;
      const snapshot = buildSnapshot(state, new Date().toISOString());
      try {
        await api.workspaceSave(
          sessionIdFor(api.windowLabel()),
          "Last session",
          JSON.stringify(snapshot),
        );
      } catch {
        // A failed save costs the next restore, not this session. Not worth a notice.
        return;
      }

      // Each pane's visible history, keyed by the id the snapshot recorded.
      await Promise.all(
        snapshot.panes.map(async (saved) => {
          // A pane reading input it does not echo is at a password prompt, and its screen
          // is the one screen that must not reach the database. Skipped before it is
          // serialised rather than only refused at the other end — the host refuses it
          // too, and both are wanted: this one keeps the text out of an IPC payload, and
          // that one is the last point before the write and knows the pane's real state.
          //
          // The cost is stated rather than hidden: this pane keeps whatever row the last
          // save left, so a restore brings back an older screen. The pane says it is
          // holding a password prompt while it holds one, which is where the reason is
          // readable — a capture that stops without saying so is a capability claim in
          // reverse.
          if (state.panes[saved.id]?.secureInput) return;
          const body = serialisePane(saved.id);
          if (!body) return;
          await api
            .scrollbackSave(
              saved.id,
              state.panes[saved.id]?.backendId ?? null,
              // A shell held in for want of an answer is not what the command would have
              // written, and a later launch may run that command (#489).
              saved.program ?? (saved.heldCommand?.unasked ? null : saved.heldCommand?.program) ?? null,
              saved.cwd || null,
              body,
            )
            .then(() => onSaved?.(saved.id))
            .catch(() => {});
        }),
      );
      // Panes that are gone should not keep their output. Done after the save so a pane
      // still in the snapshot is never caught by it.
      //
      // A pane's `restoreKey` is kept alongside its own id, and that is not tidiness: a
      // save runs shortly after a restore — the restore *is* a layout change — and a pane
      // reads the output it is restoring from a moment later still. Retaining only the
      // new ids deleted the row the pane was about to read, so a restore that was merely
      // slow became a restore with nothing to show and no way back. One generation is
      // held at most: the next restart gives each pane a new key and drops the last.
      const live = Object.values(state.panes)
        .map((pane) => pane.restoreKey)
        .filter((key): key is string => Boolean(key));
      await api
        .scrollbackRetain([...new Set([...snapshot.panes.map((p) => p.id), ...live])])
        .catch(() => {});
    });
  },

  renameThread: async (threadId, title) => {
    // The host trims and bounds, and answers with what it stored — so the row is set from
    // that answer rather than from what was typed. A control that showed a name the
    // record does not hold is the same defect as a stale one, arrived at from the other
    // side.
    //
    // Not optimistic, unlike `forgetThread` beside it: a rename is a small, instant write
    // and a refusal has something to say — blank, or past the Deck's column — which a row
    // that had already changed would be arguing with.
    try {
      const stored = await api.threadRename(threadId, title);
      set((s) => {
        const thread = s.threads[threadId];
        return thread
          ? { threads: { ...s.threads, [threadId]: { ...thread, title: stored } } }
          : {};
      });
    } catch (e) {
      get().pushNotice(describeError(e));
    }
  },

  forgetThread: async (threadId) => {
    // Off the Deck first, then off the disk. The row is what the person pressed on, so
    // it going is the answer to the press; a failed delete puts it back and says why,
    // which is a smaller lie than a row that lingers with no account of itself.
    const kept = get().threads[threadId];
    // The token series goes with the row, and it is worth saying why it was not going
    // before: every reader of `costPoints` starts from `threads` and looks the series up
    // by id, so an orphaned key draws nothing, changes nothing and shows up nowhere. It is
    // a leak that is invisible by construction, which is the kind that survives a review,
    // and a window left open for a day forgetting Threads as it goes keeps every one of
    // their series.
    const keptPoints = get().costPoints[threadId];
    // A handoff window prepared from this Thread goes with it: the host drops the packet when
    // the Thread is forgotten, and a window still offering to send it would be offering a
    // packet that no longer exists.
    if (get().handoffWindow?.from.id === threadId) set({ handoffWindow: null });
    set((s) => {
      const next = { ...s.threads };
      delete next[threadId];
      const points = { ...s.costPoints };
      delete points[threadId];
      return {
        threads: next,
        costPoints: points,
        activeThreadId: s.activeThreadId === threadId ? null : s.activeThreadId,
      };
    });
    try {
      await api.threadForget(threadId);
    } catch (e) {
      // Both halves come back, because the row coming back with no series would be a
      // Thread whose history had silently been dropped by a delete that failed.
      if (kept) {
        set((s) => ({
          threads: { ...s.threads, [threadId]: kept },
          costPoints:
            keptPoints === undefined
              ? s.costPoints
              : { ...s.costPoints, [threadId]: keptPoints },
        }));
      }
      get().pushNotice(describeError(e));
    }
  },

  noteStopOutcome: (threadId, outcome) =>
    set((s) => {
      const was = s.threads[threadId];
      if (!was) return {};
      const keptWorktree = outcome.kind === "kept" ? outcome.path : undefined;
      // A Stop clears the host's launch record, so a stopped Thread is not offered back.
      const resumable = was.resumable
        ? { can: false as const, why: t("threads.resume.unrecorded") }
        : undefined;
      const next = { ...was, keptWorktree, resumable, canFork: false, kept: undefined };
      return { threads: { ...s.threads, [threadId]: next } };
    }),

  takeBackThreads: async () => {
    let told: api.HeldThread[];
    try {
      told = await api.threadsTakeBack();
    } catch (e) {
      get().pushNotice(t("threads.kept.unread", { reason: describeError(e) }));
      return;
    }
    // One that `tervin agent start` left while this window was opening is not in the list yet.
    if (told.some((one) => !get().threads[one.thread_id])) await get().loadRecentThreads();
    const back = told.filter((one) => one.standing === "back");
    for (const one of told) if (one.standing !== "back") get().noteKept(one);
    // Announced as each was taken back; what it did before the quit is only on disk.
    for (const { thread_id: id } of back) {
      await get().loadThreadEvents(id).catch((e) => get().pushNotice(describeError(e)));
    }
    for (const one of back.filter((each) => each.others)) {
      const title = get().threads[one.thread_id]?.title ?? one.thread_id;
      get().pushNotice(`${title}: ${one.said}`);
    }
    if (back.length > 0) get().pushNotice(t("threads.kept.back", { n: back.length }));
  },

  noteKept: (kept) =>
    set((s) => {
      const was = s.threads[kept.thread_id];
      if (!was) return {};
      const resumable = kept.can_resume
        ? { can: true as const }
        : { can: false as const, why: kept.said };
      const next = { ...was, kept, resumable, canFork: was.canFork && kept.can_resume };
      return { threads: { ...s.threads, [kept.thread_id]: next } };
    }),

  forgetAllThreads: async () => {
    // Not optimistic, unlike the single delete. This one is unrecoverable and covers
    // everything, so the list is emptied only once the database says it is — a screen
    // that cleared and then came back would be worse here than a moment's wait.
    try {
      await api.threadsForgetAll();
    } catch (e) {
      get().pushNotice(describeError(e));
      return;
    }
    set({
      threads: {},
      costPoints: {},
      // Every packet went with every Thread, host-side; the window offering one goes too.
      handoffWindow: null,
      activeThreadId: null,
      threadsLoaded: "loaded",
    });
  },

  loadRecentThreads: async () => {
    // The Deck's own history, read from the only place a Thread survives a window.
    //
    // `threads` in this store is filled as Threads start, so a relaunched window drew
    // "No agent Threads yet" beside a database holding ten of them — a false sentence
    // about the one thing the surface exists to list. Deliberately not part of
    // `restoreSession`: that is gated on the session-restore setting and on there being
    // no tabs yet, and neither has anything to do with whether the work you did
    // yesterday is worth showing.
    let stored: api.StoredThread[];
    try {
      stored = await api.threadsRecent();
    } catch {
      // A failed read costs the history, not the session. The Deck's empty state says
      // it could not be read rather than that there is none — see `threadsLoaded`.
      set({ threadsLoaded: "failed" });
      return;
    }

    // What was heard of a row before it was here, given to it as a registration gives it. What
    // did not fit is on disk, where opening the row reads it.
    const heard: Array<[string, api.ThreadState]> = [];
    set((s) => {
      const merged: Record<string, ThreadView> = {};
      const held = { ...s.heldThreadEvents };
      for (const row of stored) {
        // A live Thread outranks its stored row every time: the row is what was last
        // written to disk and the view is what is happening now.
        if (s.threads[row.id]) continue;
        const bucket = held[row.id];
        delete held[row.id];
        if (bucket?.state) heard.push([row.id, bucket.state]);
        merged[row.id] = {
          id: row.id,
          profileId: "",
          runtimeId: row.agent.runtime_id,
          title: row.task_title,
          // Never the stored state on a row loaded from disk, and for two reasons.
          //
          // A row the registry does not hold is not running: its agent process went
          // with the host that started it. So a row that groups as *working* is a false
          // claim however it got there — and nine of them did, all reading `starting`
          // under a heading saying WORKING.
          //
          // And the stored state cannot be trusted anyway on rows written before this
          // landed: `thread_start` wrote `starting` once and nothing wrote it again, so
          // a Thread that ran for an hour and finished still says `starting` on disk.
          // `set_thread_state` fixes that going forward; it cannot fix what is already
          // written. A terminal state is believed because both bugs only ever leave a
          // row *behind* its true state, never past it.
          state: storedDeckState(row.state),
          events: bucket?.events ?? [],
          capabilities: null,
          permissions: null,
          info: null,
          // Nothing here is running, for the reason above — and a row whose *stored*
          // state was not terminal is one that was cut off rather than one that
          // finished. That is derived here rather than recorded at quit time, because
          // the database knows it whether or not a snapshot was written. A registry
          // answer that says otherwise takes both back (`refreshThreadInfo`).
          ...(deckGroup(row.state) === "done" || deckGroup(row.state) === "failed" || row.state === "unknown"
            ? {}
            : { interruptedByRestart: { wasDoing: row.state, cwd: row.cwd } }),
          // Kept so the timeline can be fetched on demand. Loading every Thread's events
          // at launch would be the whole history in memory for rows most of which are
          // never opened.
          storedOnly: true,
          hasPlan: row.has_plan,
          role: row.role ?? null,
          parentId: row.lineage?.parent ?? null,
          onTask: row.launch?.task_id != null,
          canFork: row.launch?.can_fork === true && Boolean(row.resume_id),
          resumable: !row.launch
            ? { can: false, why: t("threads.resume.unrecorded") }
            : !row.resume_id
              ? { can: false, why: t("threads.resume.noSession", { runtime: row.agent.display_name }) }
              : { can: true },
        };
      }
      return {
        threads: { ...merged, ...s.threads },
        heldThreadEvents: held,
        threadsLoaded: "loaded" as const,
      };
    });
    for (const [threadId, state] of heard) get().setThreadState(threadId, state);
    // A webview reload loses this map and not the host's sessions, so a row can still
    // name a session the registry holds. Asked after the rows are in, so an answer written meanwhile, a stop's `null`
    // included, is ordered against this one by `refreshThreadInfo` rather than lost.
    for (const row of stored) {
      if (!get().threads[row.id]?.info) void get().refreshThreadInfo(row.id);
    }
  },

  restoreSession: async (freshPane) => {
    if (!get().appearance.restoreSession) return false;
    // Once a window, and not "while it has no tab": one opened before startup got here would
    // keep the last session away, and the next save would write over it (#1050).
    if (get().bootstrapped) return false;

    const unread = () => {
      set({ sessionUnread: true });
      get().pushNotice(t("session.unread"));
      return false;
    };
    let saved;
    try {
      saved = await readSavedSession();
    } catch {
      return unread();
    }
    if (holdsNoTab(saved)) return false;
    const snapshot = parseSnapshot(saved);
    if (!snapshot) return unread();

    const mayStart = snapshot.panes.some((pane) => pane.program || pane.heldCommand)
      ? await askWhichMayStart()
      : undefined;
    const created: Pane[] = [];
    const plan = planRestore(
      snapshot,
      (saved) => {
        const pane = freshPane(saved);
        created.push(pane);
        return pane.id;
      },
      mayStart,
    );
    // Nothing usable in the file, so the caller opens a fresh pane instead.
    if (plan.tabs.length === 0) return unread();

    // `restoreKey` is what lets each pane find the output saved against the pane it
    // replaces; the ids themselves cannot be reused, since they name dead processes.
    //
    // `attachId` is the one thing in a snapshot that might not name a dead process.
    // It is carried across as a question rather than an answer: `TerminalPane` asks
    // the supervisor about it, and everything downstream — whether history is
    // replayed, and which line is drawn under it — follows from what it is told.
    const byNewId = new Map(plan.panes.map((p) => [p.newId, p]));
    const panes: Record<string, Pane> = {};
    for (const pane of created) {
      const planned = byNewId.get(pane.id);
      if (!planned) continue;
      panes[pane.id] = {
        ...pane,
        restoreKey: planned.restoreKey,
        ...(planned.backendId ? { attachId: planned.backendId } : {}),
        ...(planned.agentSession ? { restoredAgent: planned.agentSession } : {}),
        ...(planned.heldCommand ? { heldCommand: planned.heldCommand } : {}),
        // Where it is to start if a later launch runs it, whatever its shell does meanwhile.
        ...(planned.heldCommand?.unasked ? { launchCwd: planned.cwd } : {}),
        ...(planned.offerHeld ? { offerHeld: true } : {}),
      };
    }

    const tabs: Tab[] = plan.tabs.map((tab) => ({
      id: nextTabId(),
      title: tab.title,
      titlePinned: tab.titlePinned,
      root: tab.root,
      activePaneId: tab.activePaneId,
      // A zoom is part of the arrangement, so it comes back (spec 051, Q8's default).
      zoomedPaneId: tab.zoomedPaneId,
      ...(tab.colour ? { colour: tab.colour } : {}),
      ...(tab.group ? { group: tab.group } : {}),
      ...(tab.groupCollapsed ? { groupCollapsed: true } : {}),
      ...(tab.pinned ? { pinned: true } : {}),
      ...(tab.muted ? { muted: true } : {}),
    }));

    const active = tabs[plan.activeTabIndex] ?? tabs[0];
    if (!active) return false;
    const placed = placedAgain(plan.tabs, tabs, snapshot.spaces);
    // Every pane brought back is new, so no broadcast in force was meant to reach one.
    // It is null at launch, which is when this runs; cleared rather than assumed, because
    // a set that survived a restore would be a mode nobody switched on.
    // Threads are not restored here. They come from `loadRecentThreads`, which reads
    // the database — the only place a Thread survives a window, and one that knows about
    // the Threads this project ran before this session as well as the ones it cut off.
    // Two writers of `threads` at launch would race; one that knows less would lose.
    // The reads above take time, and a terminal opened meanwhile is running: it stays, in front
    // of the person who opened it, after what came back (#1050).
    set((s) => ({
      ...placed,
      tabs: [...placed.tabs, ...s.tabs],
      panes: { ...panes, ...s.panes },
      activeTabId: s.activeTabId ?? active.id,
      broadcast: null,
    }));
    return true;
  },

  ensureFirstPane: (pane) =>
    set((s) => {
      if (s.tabs.length > 0 || Object.keys(s.panes).length > 0) return {};
      const id = nextTabId();
      return {
        tabs: [
          {
            id,
            title: pane.title,
            titlePinned: false,
            root: leaf(pane.id),
            activePaneId: pane.id,
            zoomedPaneId: null,
          },
        ],
        activeTabId: id,
        panes: { [pane.id]: pane },
      };
    }),

  addPane: (pane, tabId) => {
    // Same reshape as a split, by the same route: this lands beside the focused pane.
    markReshape(get().tabs.find((t) => t.id === (tabId ?? get().activeTabId))?.root);
    set((s) => {
      const targetId = tabId ?? s.activeTabId;
      const tabs = [...s.tabs];
      let activeTabId = s.activeTabId;

      const index = targetId ? tabs.findIndex((t) => t.id === targetId) : -1;
      if (index < 0) {
        const id = nextTabId();
        tabs.push({
          id,
          title: pane.title,
          titlePinned: false,
          root: leaf(pane.id),
          activePaneId: pane.id,
          zoomedPaneId: null,
        });
        activeTabId = id;
      } else {
        const tab = tabs[index]!;
        tabs[index] = tab.root
          ? {
              ...tab,
              // A pane added without an explicit split lands beside the focused
              // one, which is what "+ Pane" means.
              root: splitPane(tab.root, tab.activePaneId ?? "", "row", pane.id),
              activePaneId: pane.id,
              zoomedPaneId: null,
            }
          : { ...tab, root: leaf(pane.id), activePaneId: pane.id };
      }

      return { tabs, activeTabId, panes: { ...s.panes, [pane.id]: pane } };
    });
  },

  removePane: (paneId) => {
    const before = get().broadcast;
    // Removing one side of a two-way split collapses it, and the pane that survives ends
    // up one level higher in the tree than it was — a new component, and a dead shell
    // without this. The pane being removed is marked too and is unaffected: its record
    // goes below, and the teardown requires both.
    markReshape(get().tabs.find((t) => t.root && listPanes(t.root).includes(paneId))?.root);
    set((s) => {
      const panes = { ...s.panes };
      delete panes[paneId];
      // A pane that no longer exists cannot be observed, so nothing it started can still
      // be reported as running. The pane component clears this too, on unmount; doing it
      // here as well means the store stays consistent without depending on the order
      // React happens to tear things down in.
      const runningBlocks = Object.fromEntries(
        Object.entries(s.runningBlocks).filter(([, r]) => r.paneId !== paneId),
      );
      // A result kept for a pane that is gone can never be shown or answered: the tab it
      // would have marked no longer contains that pane.
      const finishedBlocks = withoutFinished(s.finishedBlocks, [paneId]);
      // For the same reason, and one more: the row names a pane the user can no longer
      // look at to decide, so the question has stopped being answerable. Leaving it
      // would offer an Allow button for a program that has already gone.
      const clipboardRequests = s.clipboardRequests.filter((r) => r.paneId !== paneId);
      const clipboardReads = s.clipboardReads.filter((r) => r.paneId !== paneId);

      const tabs = s.tabs
        .map((tab) => {
          if (!tab.root || !listPanes(tab.root).includes(paneId)) return tab;
          const root = closePaneNode(tab.root, paneId);
          return {
            ...tab,
            root,
            activePaneId:
              tab.activePaneId === paneId ? heir(tab.root, paneId) : tab.activePaneId,
            // A zoom on a closed pane has nothing left to show.
            zoomedPaneId: tab.zoomedPaneId === paneId ? null : tab.zoomedPaneId,
          };
        })
        // A tab with no panes is not a tab.
        .filter((tab) => tab.root !== null);

      return {
        panes,
        tabs,
        runningBlocks,
        finishedBlocks,
        clipboardRequests,
        clipboardReads,
        // A question about a tab that has just gone cannot be answered, and leaving it
        // set would keep `overlayOpen` true with nothing on screen — the terminal would
        // give up the keyboard to a dialog nobody can see.
        pendingClose:
          s.pendingClose && !tabs.some((t) => t.id === s.pendingClose!.tabId)
            ? null
            : s.pendingClose,
        // A closed pane leaves the broadcast. It has to leave from here rather than being
        // skipped at the write: a set that still named it would keep saying "3 panes"
        // over two, which is the one claim this feature must not make.
        broadcast: survivingBroadcast(s.broadcast, tabs),
        activeTabId: tabs.some((t) => t.id === s.activeTabId)
          ? s.activeTabId
          : (tabs[0]?.id ?? null),
      };
    });
    // The mode can end here — one pane left is not a broadcast — and the sentence on the
    // rail describes a thing that is now off.
    withdrawBroadcastNotices(get(), before);
  },

  setActivePane: (paneId) => {
    set((s) => ({
      tabs: s.tabs.map((tab) =>
        tab.root && listPanes(tab.root).includes(paneId)
          ? {
              ...tab,
              activePaneId: paneId,
              // The keyboard is never in a pane a zoom hides: moving it to one ends the
              // zoom, so the pane typed into is the pane on screen. Every route that moves
              // focus comes through here: a chord, ⌥⌘U, a click, a banner click.
              zoomedPaneId: tab.zoomedPaneId === paneId ? paneId : null,
            }
          : tab,
      ),
      activeTabId:
        s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId))?.id ??
        s.activeTabId,
      // Looking at the pane is the acknowledgement. Only this one: a sibling that rang
      // while you were elsewhere is still unread.
      panes: withoutBell(s.panes, [paneId]),
    }));
    // No follow started here, and that is deliberate rather than an omission: moving
    // focus does move the project root, and `followFocusChanges` is what notices — for
    // this setter and for the four others that change which pane is being looked at.
  },

  addTab: () => {
    const id = nextTabId();
    set((s) => ({
      tabs: [
        ...s.tabs,
        {
          id,
          title: "Shell",
          titlePinned: false,
          root: null,
          activePaneId: null,
          zoomedPaneId: null,
        },
      ],
      activeTabId: id,
    }));
    return id;
  },

  closeTab: (tabId) => {
    const before = get().broadcast;
    set((s) => {
      const tab = s.tabs.find((t) => t.id === tabId);
      if (!tab) return {};

      // The panes go with it, and they have to go from here: dropping the tab is what
      // unmounts them, `TerminalPane`'s cleanup closes the PTY on unmount, and a pane
      // record left behind would then describe a shell that has already ended — visible
      // to the status rail and saved into the next session.
      const ids = tab.root ? listPanes(tab.root) : [];
      const panes = { ...s.panes };
      for (const id of ids) delete panes[id];
      const runningBlocks = Object.fromEntries(
        Object.entries(s.runningBlocks).filter(([, r]) => !ids.includes(r.paneId)),
      );

      const tabs = s.tabs.filter((t) => t.id !== tabId);
      return {
        tabs,
        panes,
        runningBlocks,
        // As `removePane` does, and for its reason.
        clipboardRequests: s.clipboardRequests.filter((r) => !ids.includes(r.paneId)),
        clipboardReads: s.clipboardReads.filter((r) => !ids.includes(r.paneId)),
        // Whatever raised the question, it has been answered by the tab going away.
        pendingClose: s.pendingClose?.tabId === tabId ? null : s.pendingClose,
        // Every member went with the tab, since a broadcast covers one tab.
        broadcast: survivingBroadcast(s.broadcast, tabs),
        // The same fallback `removePane` uses: keep the selection when it survived, take
        // the first tab when it did not, and null when there are none left — which is the
        // empty state, not a broken one.
        activeTabId: tabs.some((t) => t.id === s.activeTabId)
          ? s.activeTabId
          : (tabs[0]?.id ?? null),
      };
    });
    withdrawBroadcastNotices(get(), before);
  },

  rememberClosed: (scope, id, serialisePane) => {
    const now = Date.now();
    const state = get();
    const entry =
      scope === "tab"
        ? closedTab(state, id, serialisePane, now)
        : closedPane(state, id, serialisePane, now);
    set((s) => ({ recentlyClosed: remembered(s.recentlyClosed, entry, now) }));
  },

  reopenClosed: (freshPane) => {
    const now = Date.now();
    const [entry, ...rest] = remembered(get().recentlyClosed, null, now);
    set({ recentlyClosed: rest });
    if (!entry || now - entry.closedAt >= REOPEN_WINDOW_MS) return false;

    const created: Pane[] = [];
    const plan = planRestore(entry.snapshot, (saved) => {
      const pane = freshPane(saved);
      created.push(pane);
      return pane.id;
    });
    const byNewId = new Map(plan.panes.map((p) => [p.newId, p]));
    const panes: Record<string, Pane> = {};
    for (const pane of created) {
      const planned = byNewId.get(pane.id);
      if (!planned) continue;
      panes[pane.id] = {
        ...pane,
        reopened: { output: entry.output[planned.restoreKey] ?? null, closedAt: entry.closedAt },
      };
    }
    const [tab] = plan.tabs;
    if (!tab) return false;

    // One pane, back into the tab it left when that tab is still open.
    const home = entry.pane && get().tabs.find((t) => t.id === entry.pane!.tabId);
    const newId = tab.paneIds[0];
    const root = entry.pane && newId ? treeWithPane(entry.pane, home, newId) : null;
    if (home && root && newId) {
      markReshape(home.root);
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === home.id ? { ...t, root, activePaneId: newId, zoomedPaneId: null } : t,
        ),
        panes: { ...s.panes, ...panes },
        activeTabId: home.id,
      }));
      return true;
    }
    const id = nextTabId();
    set((s) => ({
      tabs: [
        ...s.tabs,
        {
          id,
          title: tab.title,
          titlePinned: tab.titlePinned,
          root: tab.root,
          activePaneId: tab.activePaneId,
          zoomedPaneId: tab.zoomedPaneId,
          ...(tab.muted ? { muted: true } : {}),
        },
      ],
      panes: { ...s.panes, ...panes },
      activeTabId: id,
    }));
    return true;
  },

  moveTab: (tabId, toIndex) =>
    set((s) => {
      const from = s.tabs.findIndex((t) => t.id === tabId);
      if (from === -1) return {};
      const to = Math.min(Math.max(toIndex, 0), s.tabs.length - 1);
      // A move to where it already is would still hand back a new array, and every tab
      // in the strip would rerender for a drop that changed nothing.
      if (to === from) return {};
      const tabs = [...s.tabs];
      const [moved] = tabs.splice(from, 1);
      tabs.splice(to, 0, moved!);
      const ordered = pinnedFirst(tabs);
      if (ordered.every((t, i) => t === s.tabs[i])) return {};
      // `activeTabId` is deliberately untouched: moving the tab you are working in must
      // not move you out of it, and moving a background tab must not pull you into it.
      return { tabs: ordered };
    }),

  moveTabs: (tabIds, gap) => set((s) => ({ tabs: movedTogether(s.tabs, tabIds, gap) })),

  setTabsPinned: (tabIds, pinned) =>
    set((s) => ({
      tabs: pinnedFirst(
        s.tabs.map((tab) => {
          if (!tabIds.includes(tab.id) || Boolean(tab.pinned) === pinned) return tab;
          const { pinned: _was, ...rest } = tab;
          if (!pinned) return rest;
          // A group is one run in the strip, and a pin would leave a piece of it at the front.
          const { group: _left, groupCollapsed: _with, ...alone } = rest;
          return { ...alone, pinned: true };
        }),
      ),
    })),

  setTabsMuted: (tabIds, muted) =>
    set((s) => ({
      tabs: s.tabs.map((tab) => {
        // What floats over a tab is part of it.
        const on = tab.aside?.kind === "float" ? tab.aside.over : tab.id;
        return tabIds.includes(tab.id) || tabIds.includes(on) ? { ...tab, muted } : tab;
      }),
    })),

  setPendingClose: (pendingClose) => set({ pendingClose }),
  setPendingCopy: (pendingCopy) => set({ pendingCopy }),

  setActiveTab: (activeTabId) =>
    set((s) => {
      const tab = s.tabs.find((t) => t.id === activeTabId);
      // Every pane in the tab, not just its active one: the marker was on the tab, so
      // selecting the tab is what answers it. Leaving a split sibling marked would keep
      // the dot lit on the tab the user is already looking at.
      //
      // And only when selecting it puts those panes on screen. Clicking a tab while
      // History is up does not show its terminal, so answering the marker there would
      // throw away the one thing saying a program rang or a command ended.
      // What floats over it and is docked beside it comes on screen with it.
      const shown = tab ? visiblePanes({ ...s, activeTabId }) : [];
      return {
        activeTabId,
        panes: withoutBell(s.panes, shown),
        finishedBlocks: withoutFinished(s.finishedBlocks, shown),
      };
    }),

  splitFocusedPane: (direction, newPane) => {
    // The pane being split moves from the top of the tab's tree into a split, which is a
    // different place in the element tree and therefore a new component.
    markReshape(get().tabs.find((t) => t.id === get().activeTabId)?.root);
    set((s) => {
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      if (!tab?.root || !tab.activePaneId) {
        // Nothing to split against: this is the tab's first pane.
        return {
          tabs: s.tabs.map((t) =>
            t.id === s.activeTabId
              ? { ...t, root: leaf(newPane.id), activePaneId: newPane.id }
              : t,
          ),
          panes: { ...s.panes, [newPane.id]: newPane },
        };
      }
      return {
        tabs: s.tabs.map((t) =>
          t.id === tab.id
            ? {
                ...t,
                root: splitPane(t.root!, t.activePaneId!, direction, newPane.id),
                activePaneId: newPane.id,
                // Splitting while zoomed would hide the pane just created.
                zoomedPaneId: null,
              }
            : t,
        ),
        panes: { ...s.panes, [newPane.id]: newPane },
      };
    });
  },

  resizeFocusedSplit: (splitId, dividerIndex, delta) =>
    set((s) => ({
      tabs: s.tabs.map((tab) =>
        tab.id === s.activeTabId && tab.root
          ? { ...tab, root: resizeSplit(tab.root, splitId, dividerIndex, delta) }
          : tab,
      ),
    })),

  moveFocusedDivider: (splitId, dividerIndex, position) =>
    set((s) => ({
      tabs: s.tabs.map((tab) =>
        tab.id === s.activeTabId && tab.root
          ? { ...tab, root: setDividerPosition(tab.root, splitId, dividerIndex, position) }
          : tab,
      ),
    })),

  focusAdjacentPane: (forward) => {
    const s = get();
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    if (!tab?.root || !tab.activePaneId) return;
    const next = forward
      ? nextPaneOf(tab.root, tab.activePaneId)
      : prevPaneOf(tab.root, tab.activePaneId);
    // Through `setActivePane`, so a zoom ends here as it does on every other route.
    if (next) s.setActivePane(next);
  },

  focusPaneToward: (dir) => {
    const s = get();
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    if (!tab?.root || !tab.activePaneId) return;
    // From the fractions, so a pane behind a zoom has a place, and through
    // `setActivePane`, so arriving there ends the zoom.
    const next = neighbour(paneRects(tab.root), tab.activePaneId, dir);
    if (next) s.setActivePane(next);
  },

  // Sizes only: every node keeps its id, so no pane is rebuilt and nothing needs marking.
  resizeFocusedToward: (dir) =>
    set((s) => ({
      tabs: s.tabs.map((tab) =>
        tab.id === s.activeTabId && tab.root && tab.activePaneId
          ? { ...tab, root: resizeToward(tab.root, tab.activePaneId, dir) }
          : tab,
      ),
    })),

  equalizeTab: () =>
    set((s) => ({
      tabs: s.tabs.map((tab) =>
        tab.id === s.activeTabId && tab.root ? { ...tab, root: evenSizes(tab.root) } : tab,
      ),
    })),

  arrangeTab: (preset) => {
    const s = get();
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    if (!tab?.root) return;
    if (listPanes(tab.root).length < 2) {
      s.pushNotice(t("app.notice.nothingToArrange"));
      return;
    }
    // Every pane changes place in the element tree, so every one is marked before the
    // state change that remounts it, or its teardown would close the shell.
    markReshape(tab.root);
    set((st) => ({
      tabs: st.tabs.map((x) =>
        x.id === tab.id && x.root
          ? {
              ...x,
              root: arrange(x.root, preset, x.activePaneId ?? ""),
              // An arrangement is asked for to be seen; a zoom would hide it.
              zoomedPaneId: null,
            }
          : x,
      ),
    }));
  },

  movePaneToward: (dir) => {
    const s = get();
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    if (!tab?.root || !tab.activePaneId) return;
    const target = neighbour(paneRects(tab.root), tab.activePaneId, dir);
    if (!target) return;
    // A swap rebuilds both components, as `swapFocusedPane` below says.
    markReshape(tab.root);
    set((st) => ({
      tabs: st.tabs.map((x) =>
        x.id === tab.id && x.root
          ? { ...x, root: movePane(x.root, tab.activePaneId!, target, "centre") }
          : x,
      ),
    }));
  },

  dropPane: (paneId, targetId, edge) => {
    const tab = get().tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
    if (!tab?.root || paneId === targetId || !listPanes(tab.root).includes(targetId)) return;
    markReshape(tab.root);
    set((st) => ({
      tabs: st.tabs.map((x) =>
        x.id === tab.id && x.root
          ? {
              ...x,
              root: movePane(x.root, paneId, targetId, edge),
              activePaneId: paneId,
              // The drop is asked for to be seen; a zoom would hide where it landed.
              zoomedPaneId: null,
            }
          : x,
      ),
    }));
  },

  movePaneToTab: (paneId, tabId) => {
    const s = get();
    const from = s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
    const to = s.tabs.find((t) => t.id === tabId);
    if (!from?.root || !to?.root || from.id === to.id) return;
    const moved = detachPaneNode(from.root, paneId);
    if (!moved) return;
    // Both trees reshape: the split the pane leaves collapses behind it, and the pane it
    // lands beside becomes one half of a split.
    markReshape(from.root);
    markReshape(to.root);
    const tabs = s.tabs.flatMap((t): Tab[] => {
      if (t.id === from.id) {
        // `closeTab` is not reused: it deletes the records of the panes it held.
        if (!moved.remaining) return [];
        return [
          {
            ...t,
            root: moved.remaining,
            activePaneId: t.activePaneId === paneId ? heir(from.root!, paneId) : t.activePaneId,
            zoomedPaneId: t.zoomedPaneId === paneId ? null : t.zoomedPaneId,
          },
        ];
      }
      if (t.id === to.id && t.root) {
        const beside = t.activePaneId ?? listPanes(t.root)[0]!;
        return [
          {
            ...t,
            root: splitPane(t.root, beside, "row", paneId),
            activePaneId: paneId,
            zoomedPaneId: null,
          },
        ];
      }
      return [t];
    });
    // The pane leaves the broadcast of the tab it left and joins none in the tab it went
    // to, whose membership was fixed when it was switched on.
    set({ tabs, activeTabId: to.id, broadcast: survivingBroadcast(s.broadcast, tabs) });
    withdrawBroadcastNotices(get(), s.broadcast);
    // As `detachPane` does: a tab nothing has drawn yet mounts only on the Terminal surface.
    get().setSurface("terminal");
  },

  openTaskTab: async ({ title, worktree }) => {
    const open = get().tabs.find((t) => t.worktree === worktree);
    if (open) {
      get().setActiveTab(open.id);
      get().setSurface("terminal");
      return;
    }
    // Asked first, because a spawn into a directory that has gone succeeds and starts the
    // shell in $HOME with nothing said (T007), under a header claiming the worktree. Only
    // `no_such_path` is evidence of absence: a worktree this process did not cut is refused
    // as outside the project, which says it exists.
    try {
      await api.fsListDir(worktree);
    } catch (e) {
      if (errorCode(e) === "no_such_path") {
        get().pushNotice(
          t("store.sWorktreeIsNotOn", { title, worktree, reason: describeError(e) }),
        );
        return;
      }
    }
    // A login shell and not the default profile: a profile can name a program, and an
    // ssh session would not be this worktree. No Thread: a bound pane's Blocks are counted
    // as the agent's (`builder.set_thread`), and these are the person's.
    const pane: Pane = {
      id: crypto.randomUUID(),
      title: "Shell",
      cwd: worktree,
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    };
    const id = nextTabId();
    set((s) => ({
      tabs: [
        ...s.tabs,
        {
          id,
          title,
          titlePinned: true,
          root: leaf(pane.id),
          activePaneId: pane.id,
          zoomedPaneId: null,
          worktree,
        },
      ],
      panes: { ...s.panes, [pane.id]: pane },
      activeTabId: id,
    }));
    get().setSurface("terminal");
  },

  swapFocusedPane: () => {
    // A swap exchanges two leaves' pane ids, so each of the two components keeps its
    // place and changes which pane it draws. `TerminalPane`'s effect is keyed on the pane
    // id, so both sides tear down and build again — the same loss by a different route.
    markReshape(get().tabs.find((t) => t.id === get().activeTabId)?.root);
    set((s) => {
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      if (!tab?.root || !tab.activePaneId) return {};
      const next = nextPaneOf(tab.root, tab.activePaneId);
      if (!next || next === tab.activePaneId) return {};
      return {
        tabs: s.tabs.map((t) =>
          t.id === tab.id ? { ...t, root: swapPanes(t.root!, t.activePaneId!, next) } : t,
        ),
      };
    });
  },

  detachPane: (paneId) => {
    const s = get();
    const from = s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
    if (!from?.root) return false;
    if (from.aside && listPanes(from.root).length < 2) {
      // Floating or docked, it has a strip to go to, and nothing of it is drawn anew.
      const { aside: _place, ...tab } = from;
      set({ tabs: s.tabs.map((one) => (one.id === from.id ? tab : one)), activeTabId: from.id });
      get().setSurface("terminal");
      return true;
    }
    if (listPanes(from.root).length < 2) {
      // Moving the only pane in a tab produces the same tab under a different id, having
      // thrown away its name and its position in the strip. Said rather than ignored: a
      // bound chord that does nothing at all reads as a broken feature.
      get().pushNotice(t("store.nothingToDetachThisPane"));
      return false;
    }

    const index = s.tabs.findIndex((t) => t.id === from.id);
    // One operation rather than a close beside a hand-built leaf: `detachPane` normalises
    // what stays — so one side of a two-way split leaves a leaf rather than a split
    // wrapping a single child — and hands back the pane's own node, so the tab that
    // receives it cannot be given a pane the tree it came from did not hold.
    const moved = detachPaneNode(from.root, paneId);
    // `from` was found by searching for this pane, so the tree does hold it.
    if (!moved) return false;
    const tabs = [...s.tabs];
    tabs[index] = {
      ...from,
      root: moved.remaining,
      activePaneId: from.activePaneId === paneId ? heir(from.root, paneId) : from.activePaneId,
      // A zoom on a pane that has left has nothing to show.
      zoomedPaneId: from.zoomedPaneId === paneId ? null : from.zoomedPaneId,
    };
    // Beside the tab it came out of, which is where it was a moment ago. Appending to
    // the end of the strip would put it as far from its siblings as the strip allows.
    tabs.splice(index + 1, 0, {
      id: nextTabId(),
      // The pane's own name rather than "Shell": a detached `ssh prod` pane should not
      // arrive in a tab claiming to be a local shell. An unpinned tab still follows the
      // pane's title afterwards.
      title: s.panes[paneId]?.title ?? "Shell",
      titlePinned: false,
      root: moved.detached,
      activePaneId: paneId,
      zoomedPaneId: null,
    });

    // Before the state change, because the state change is what unmounts the pane: the
    // teardown that follows reads this mark to decide whether the shell is ending or
    // only moving. The whole tab, not just the pane that leaves — the split it comes out
    // of collapses behind it, which re-parents the panes that stay.
    markReshape(from.root);
    // The pane record is deliberately untouched — including `runningBlocks`, because a
    // command that was running before the move is still running after it.
    //
    // The surface comes with it, and that is not a courtesy. `TerminalSurface` mounts
    // only tabs it has had on screen, so a tab created while Agents, Plan, Review or
    // History is up is a tab nothing renders — and ⌥⌘T is bound globally and sits in
    // the palette, so it fires from all of them. The pane would unmount with `moving`
    // set, keeping its PTY alive correctly, and then no component would mount to
    // re-register what the teardown disposed: `pane://exited`, `pane://cwd`,
    // `pane://title`, `clipboard://requested`,
    // `clipboard://read-refused` and `block://started`. An exit arriving in that
    // window was simply lost, and the tab
    // came back later drawn as a live shell with a command still running in it.
    // The pane has left the tab the broadcast covers, so it leaves the broadcast — the
    // set is filtered against the tree rather than against the pane records, which is
    // what makes a move look the same as a close here even though the shell lives on.
    set({
      // A pane out of a pinned tab opens a tab that is not one.
      tabs: pinnedFirst(tabs),
      activeTabId: tabs[index + 1]!.id,
      broadcast: survivingBroadcast(s.broadcast, tabs),
    });
    withdrawBroadcastNotices(get(), s.broadcast);
    // Through the action rather than by setting the field, so the markers a hidden
    // pane collected are answered the same way they are on every other route back
    // to the panes.
    get().setSurface("terminal");
    return true;
  },

  toggleBroadcast: () => {
    const s = get();
    if (s.broadcast) {
      set({ broadcast: null });
      // The sentence on the rail was about a mode that is now off, and a warning about
      // something that has stopped being true is the kind of stale copy that teaches
      // people to ignore the rail.
      withdrawBroadcastNotices(get(), s.broadcast);
      return;
    }

    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    const inTab = tab?.root ? listPanes(tab.root) : [];
    if (!tab || inTab.length < 2) {
      s.pushNotice(
        `${t("store.broadcastNeedsASecondPane")} ` +
          t("broadcast.otherTabs"),
      );
      return;
    }

    // Decided here, the one action the chord and the palette row both call with nothing
    // to pass, so neither entry point can let in what the other leaves out (spec 051
    // review round 1, run B).
    const files = inTab.filter((id) => fileOf(s.panes[id]?.content));
    const talks = inTab.filter((id) => conversationOf(s.panes[id]?.content));
    const pages = inTab.filter((id) => s.panes[id]?.content?.kind === "page");
    const agents = inTab.filter((id) => s.panes[id]?.threadId);
    const fullScreen = inTab.filter((id) => !agents.includes(id) && isOnAltScreen(id));
    // Typing reaches no pane the person did not see when they switched it on, unless they name it.
    const inSight = panesInSight(tab.root!, s.columnViews);
    const unseen = inTab.filter((id) => ![...files, ...talks, ...pages, ...agents, ...fullScreen, ...inSight].includes(id));
    const paneIds = inTab.filter((id) => ![...files, ...talks, ...pages, ...agents, ...fullScreen, ...unseen].includes(id));
    const named = inTab.flatMap((id) => (s.panes[id] ? [s.panes[id]] : []));
    const leftOut = leftOutSentence(named, agents, fullScreen, files, talks, pages, unseen);
    if (paneIds.length < 2) {
      // A broadcast of one member is ordinary typing with a mark over it, and of none a
      // mark over nothing. Whether the members it would have can be reached is a separate
      // fact, which each member's mark discloses (`describeBroadcast`).
      s.pushNotice(
        t("store.broadcastWasNotSwitchedOn", { n: paneIds.length, leftOut: leftOut ?? "" }),
      );
      return;
    }

    // `broadcastTargets` fans out only from a member, so a focused pane left out is the
    // one place typing does not go where the marks suggest.
    const focusedOut = tab.activePaneId !== null && !paneIds.includes(tab.activePaneId);
    // Files and conversations last and apart: the palette has no way to add one.
    const canJoin = leftOutSentence(named, agents, fullScreen, [], [], [], unseen);
    const second =
      [
        canJoin,
        focusedOut && t("store.whatYouTypeInThis"),
        canJoin && t("store.focusOneAndChooseIn", { add: t("palette.broadcast.add") }),
        leftOutSentence(named, [], [], files, talks, pages),
      ]
        .filter(Boolean)
        .join(" ") || undefined;
    set({ broadcast: { tabId: tab.id, paneIds, leftOut: second } });
    s.pushNotice(BROADCAST_NOTICE());
    if (second) s.pushNotice(second);
  },

  addToBroadcast: (paneId) => {
    if (get().broadcast) joinBroadcast(useWorkspace, [paneId]);
  },

  toggleZoom: () =>
    set((s) => ({
      tabs: s.tabs.map((tab) =>
        tab.id === s.activeTabId
          ? {
              ...tab,
              zoomedPaneId: tab.zoomedPaneId ? null : tab.activePaneId,
            }
          : tab,
      ),
    })),

  markPaneExited: (paneId, exitCode) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane) return {};
      // `connecting` is cleared here as well as on the answer, because an exit *is*
      // an answer: a spawn that produced a shell which immediately ended has been
      // answered, and a pane left saying "Connecting" would be waiting for something
      // that has already happened.
      //
      // And the secure-input claim goes with the process that made it. The host clears
      // its own record on the same event and deliberately sends no
      // `pane://secure-input {active:false}` — an `active: false` racing an exit would
      // be about a pane that has gone — so this is the only place the window's copy can
      // be dropped, and the pane record itself outlives the exit to carry "[process
      // exited]" and the offer to reconnect. Left standing it would be an amber strip,
      // a held broadcast and a skipped session write about a process that no longer
      // exists, and no event that could ever clear them.
      // And so does the progress claim: it was the process's own statement about
      // work it was doing, and a percentage that outlives the process is a claim
      // about nothing. There is no clearing event to wait for — the program that
      // would have sent st=0 is the one that just ended.
      // The program's reported status goes too, every state of it. OSC 7501 lets `done`
      // and `error` outlive the program that said them, and leaves how long to the
      // terminal; here the process that ended is the pane's own, so nothing is left in it
      // for a result to be found beside.
      const { secureInput: _ended, progress: _stated, programStatus: _claimed, agentPaused: _p, codexSession: _c, ...rest } = pane;
      return {
        panes: { ...s.panes, [paneId]: { ...rest, exited: true, exitCode, connecting: false } },
      };
    }),

  setPaneConnecting: (paneId, connecting) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane || (pane.connecting ?? false) === connecting) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, connecting } } };
    }),

  markPaneSupervisorLost: (paneId, reason) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane || pane.supervisorLost === reason) return {};
      // `connecting` goes because the question it stood for has been answered, badly:
      // a pane still waiting for a spawn whose supervisor has gone is waiting for
      // something that is not coming.
      //
      // And the progress claim goes for the reason the running Blocks and the
      // secure-input mark do on this path: it was the program's own count, arriving on
      // the connection that has just ended, and this window can no longer see whether it
      // still stands. A pane saying "nothing above is updating" beside a tab saying
      // "42%" is a status drawn about a process nobody observed — the one thing this
      // path may never do. Nor is there a later event that could correct it: the st=0
      // the program would send lands in an outage, and a replay is deliberately not
      // scanned for progress (`pane_sink`, live-only by position), so a number left
      // standing here survives even a successful reattach.
      //
      // Nothing else is touched — see the action's own documentation for why an exit is
      // not written here.
      // The program's reported status goes for the same reason, and silently: a pane
      // that dropped "working" must not be read as one whose program finished.
      const { progress: _unobservable, programStatus: _unseen, agentPaused: _p, ...rest } = pane;
      return {
        panes: { ...s.panes, [paneId]: { ...rest, supervisorLost: reason, connecting: false } },
      };
    }),

  markPaneRunning: (paneId) =>
    set((s) => {
      const pane = s.panes[paneId];
      // Unchanged is the common case — every first spawn arrives here — and a new
      // object each time would rerender the pane and its subtree for nothing.
      if (
        !pane ||
        (!pane.exited && !pane.connecting && pane.exitCode === null && !pane.supervisorLost)
      ) {
        return {};
      }
      const { supervisorLost: _found, ...rest } = pane;
      return {
        panes: {
          ...s.panes,
          [paneId]: { ...rest, exited: false, exitCode: null, connecting: false },
        },
      };
    }),

  markPaneLocal: (paneId) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane?.remote) return {};
      const { remote: _was, sshProfile: _from, ...rest } = pane;
      return { panes: { ...s.panes, [paneId]: rest } };
    }),

  setPaneBackend: (paneId, backendId) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane) return {};
      // The restored key is consumed either way. It was a question — "is this one
      // still running?" — and by the time a session id arrives or is cleared, that
      // question has been answered by the supervisor rather than by this store.
      const { backendId: _was, attachId: _tried, agentPaused: _p, codexSession: _c, ...rest } = pane;
      const next: Pane = backendId ? { ...rest, backendId } : rest;
      return { panes: { ...s.panes, [paneId]: next } };
    }),

  markPaneBell: (paneId) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane || pane.bell) return {};
      const activeTab = s.tabs.find((t) => t.id === s.activeTabId);
      // The pane the user is watching has already answered with its border. Marking its
      // tab as well would put a dot on the tab that is open, which says nothing.
      //
      // "Watching" is two conditions, not one. The border pulse is drawn inside the
      // terminal surface, and that surface is hidden rather than unmounted while History,
      // Plan, Agents or Review is up — so a bell rung then pulsed a border in a
      // `display: none` subtree, and this guard suppressed the tab marker on top of it.
      // The ring left no trace anywhere, which is precisely what a terminal must not do
      // with a message a program deliberately sent.
      if (visiblePanes(s).includes(paneId) && activeTab?.activePaneId === paneId) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, bell: true } } };
    }),

  clearPaneBells: () => set((s) => ({ panes: withoutBell(s.panes, Object.keys(s.panes)) })),

  markPaneSecureInput: (paneId, active) =>
    set((s) => {
      const pane = s.panes[paneId];
      // Unchanged is the common case: the host reports edges, but an attach is also
      // told the state of a pane already holding one, and that arrival is not an edge.
      // Returning a new object for it would rerender every pane for no change.
      if (!pane || Boolean(pane.secureInput) === active) return {};
      // Removed rather than set to `false`, so a pane that has never held one and a
      // pane that has stopped holding one are the same object — a `secureInput: false`
      // in a saved layout would be a claim about a process that no longer exists, and
      // `Object.hasOwn` is what a reader would use to tell the two apart.
      const { secureInput: _cleared, ...without } = pane;
      const next: Pane = active ? { ...pane, secureInput: true } : without;
      return { panes: { ...s.panes, [paneId]: next } };
    }),

  setPaneCwd: (paneId, cwd) => {
    set((s) => {
      const pane = s.panes[paneId];
      // Unchanged is the common case — a prompt redraw reports the same directory — and
      // returning a new object each time would rerender every pane.
      if (!pane || pane.cwd === cwd) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, cwd } } };
    });
    // The `cd` this decision is named after moves the root through
    // `followFocusChanges`, which watches the focused pane's directory and so covers
    // this setter without being told about it. The guard above is what keeps a
    // per-prompt OSC 7 free: an unchanged directory is not a state change, so nothing
    // downstream of it runs at all.
  },

  setPaneTitle: (paneId, title) =>
    set((s) => {
      const pane = s.panes[paneId];
      // Undefined rather than "": a cleared title sends the tab back to its own name,
      // and an empty string would leave a tab with nothing written on it.
      const next = title.trim() ? title : undefined;
      // The builder already drops a repeat, so this is the second line of defence
      // rather than the first — but a pane that switched back to a title it had held
      // before still arrives here as a change, and rerendering every pane for a string
      // that did not move is what the guard on `setPaneCwd` exists to avoid.
      if (!pane || pane.oscTitle === next) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, oscTitle: next } } };
    }),

  setPaneProgress: (paneId, progress) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane) return {};
      const next = progress ?? undefined;
      // A program redraws its bar far more often than it advances it, so the same
      // number arriving again is the common case; a new object each time would
      // rerender the strip and the Blocks panel on every redraw.
      const pct = (p: PaneProgressShown): number | null => ("percent" in p ? p.percent : null);
      const was = pane.progress;
      if (was === next) return {};
      if (was && next && was.state === next.state && pct(was) === pct(next)) return {};
      if (!next) {
        // Removed rather than set to nothing, so a pane whose program cleared its
        // indicator and one whose program never had one are the same object.
        const { progress: _withdrawn, ...without } = pane;
        return { panes: { ...s.panes, [paneId]: without } };
      }
      return { panes: { ...s.panes, [paneId]: { ...pane, progress: next } } };
    }),

  applyProgramStatusChange: (paneId, change) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane) return {};
      const was = pane.programStatus;
      if (change.change === "reported") {
        // A program re-reports on every redraw, so the same state again is the common
        // case and must not be a new object.
        if (was?.state === change.status.state) return {};
        return { panes: { ...s.panes, [paneId]: { ...pane, programStatus: change.status } } };
      }
      if (!was) return {};
      if (change.change === "prompt_started" && (was.state === "done" || was.state === "error")) {
        return {};
      }
      const { programStatus: _withdrawn, ...without } = pane;
      return { panes: { ...s.panes, [paneId]: without } };
    }),

  setPaneAgentPaused: (paneId, agentPaused) =>
    set((s) => {
      const pane = s.panes[paneId];
      return pane ? { panes: { ...s.panes, [paneId]: { ...pane, agentPaused } } } : {};
    }),

  noteCodexSessions: (found) =>
    set((s) => {
      const changed = Object.values(s.panes).flatMap((pane) => {
        const now = pane.backendId === undefined ? undefined : found[pane.backendId];
        if (now === undefined || (pane.codexSession ?? null) === now) return [];
        const { codexSession: _was, ...rest } = pane;
        return [[pane.id, now ? { ...rest, codexSession: now } : rest] as const];
      });
      return changed.length > 0 ? { panes: { ...s.panes, ...Object.fromEntries(changed) } } : {};
    }),

  setPaneNoBlocks: (paneId, reason) =>
    set((s) => {
      const pane = s.panes[paneId];
      // Undefined rather than null, so an absent reason is one shape rather than two —
      // the rail tests `pane.noBlocksReason` and a stored null would read the same as a
      // stored sentence to anything checking for the key.
      const next = reason ?? undefined;
      // Every Block that forms withdraws a reason there was never one of, so a working
      // pane arrives here with the same answer once per command; a new object each time
      // would rerender the workspace on every command it runs.
      if (!pane || pane.noBlocksReason === next) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, noBlocksReason: next } } };
    }),

  setPaneUnplacedBlocks: (paneId, reason) =>
    set((s) => {
      const pane = s.panes[paneId];
      // Undefined rather than null, for the reason `setPaneNoBlocks` gives: an absent
      // reason is one shape rather than two.
      const next = reason ?? undefined;
      // A pane whose prompt has lost its end mark re-announces nothing — the builder
      // says it once — but the withdrawal arrives on every prompt of a healthy pane,
      // and a new object each time would rerender the workspace per command.
      if (!pane || pane.unplacedBlocksReason === next) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, unplacedBlocksReason: next } } };
    }),

  renameTab: (tabId, title) =>
    set((s) => {
      const named = title.trim();
      return {
        tabs: s.tabs.map((tab) =>
          tab.id !== tabId
            ? tab
            : named
              ? { ...tab, title: named, titlePinned: true }
              : // The name it had is kept as the fallback, so an unpinned tab with no
                // pane title still reads as something rather than as nothing.
                { ...tab, titlePinned: false },
        ),
      };
    }),

  setTabColour: (tabId, colour) =>
    set((s) => ({
      tabs: s.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const { colour: _old, ...rest } = tab;
        return colour ? { ...rest, colour } : rest;
      }),
    })),

  setTabGroup: (tabId, group) =>
    set((s) => {
      const tab = s.tabs.find((t) => t.id === tabId);
      if (!tab) return {};
      const name = group.trim();
      // Its own group again: moving it or taking a lone tab's collapse away would be news.
      if (name === (tab.group ?? "")) return {};
      // Joining a group lets a pin go, for the reason `setTabsPinned` gives.
      const { group: left, groupCollapsed: _old, pinned: _pin, ...rest } = tab;
      const others = s.tabs.filter((t) => t.id !== tabId);
      const collapsed = others.some((t) => t.group === name && t.space === tab.space && t.groupCollapsed);
      const moved = name ? { ...rest, group: name, ...(collapsed ? { groupCollapsed: true } : {}) } : rest;
      // After the last tab of the group it joins, or of the one it left, so a group stays one
      // run in the strip; where there is none it stays where it was.
      const groups = others.map((t) => (t.space === tab.space ? t.group : undefined));
      const joined = name ? groups.lastIndexOf(name) : -1;
      const after = joined === -1 && left ? groups.lastIndexOf(left) : joined;
      const at = after === -1 ? s.tabs.indexOf(tab) : after + 1;
      return { tabs: pinnedFirst([...others.slice(0, at), moved, ...others.slice(at)]) };
    }),

  // A group is one space's (#930): the one named, else the one on screen.
  setGroupCollapsed: (group, collapsed, space = spaceHere(get())) =>
    set((s) => ({
      tabs: s.tabs.map((tab) => {
        if (tab.group !== group || tab.space !== space) return tab;
        const { groupCollapsed: _old, ...rest } = tab;
        return collapsed ? { ...rest, groupCollapsed: true } : rest;
      }),
    })),

  setExternalStatus: (paneId, actor, text) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane) return {};
      const { externalStatus: _replaced, ...rest } = pane;
      return {
        panes: { ...s.panes, [paneId]: text ? { ...rest, externalStatus: { actor, text } } : rest },
      };
    }),

  renamePane: (paneId, name) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane) return {};
      // Undefined rather than "", exactly as `setPaneTitle` writes a cleared OSC title:
      // the header falls back to the ordinal, and an empty string would leave a pane
      // labelled with nothing.
      const named = name.trim() || undefined;
      // A rename to the name it already has re-renders every pane in the workspace for
      // no change on screen. `setPaneCwd` guards the same way, one setter up, and for
      // the same reason.
      if (pane.name === named) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, name: named } } };
    }),

  // ------------------------------------------------------------- appearance

  setAppearance: (patch) => {
    const before = ownAppearance(get());
    const unused = get().ghostty.kept === null;
    const asked = { ...before, ...patch };
    // `takeFromGhostty`: no longer set in Tervin, so the default is what is beneath. Before the
    // bounds, which would put back what was set here for a number that is not there.
    for (const field of GHOSTTY_FIELDS) {
      if (asked[field] === undefined) Object.assign(asked, { [field]: DEFAULT_APPEARANCE[field] });
    }
    const appearance = withinLook(asked, before);
    set(withGhostty(appearance, keptInTervin(get().ghostty, patch, before, DEFAULT_APPEARANCE)));
    if (patch.ghosttyConfig !== undefined) void get().readGhostty();
    // Emptied here rather than in the control that switched it off, so every route to
    // that decision — Settings today, a restored record or a future control tomorrow —
    // arrives at the same erase. The list holds whatever was on the clipboard, which
    // routinely includes a credential; a switch that stopped *adding* to it and left what
    // was already there until quit would be a control that does not do what it says.
    if (patch.pasteHistory === false) clearPasteHistory();
    // Persisted best-effort: a settings write must never block the UI, and a
    // failure to save a font size is not worth an error dialog. Reopen last session is:
    // the next launch deletes saved output on the strength of it (#483).
    // In the order chosen: two answers to one switch, saved the other way round, are the
    // wrong one at the next launch (#437). And only what was asked for, because this record can
    // be older than one another window has changed (#1022).
    const { kept } = get().ghostty;
    const moved = pick(appearance, Object.keys(patch).filter((field) => patch[field as keyof Appearance] !== undefined));
    if (patch.readouts) {
      const was: Record<string, boolean> = { ...before.readouts };
      moved.readouts = Object.fromEntries(Object.entries(appearance.readouts).filter(([key, on]) => was[key] !== on));
    }
    const drop = GHOSTTY_FIELDS.filter((field) => field in patch && patch[field] === undefined);
    // The switch going on for the first time: a default nobody chose makes room for Ghostty's.
    const drop_if = unused && kept ? pick(before, GHOSTTY_FIELDS.filter((field) => !kept.includes(field))) : {};
    // Without these two a record is read as an old build's, which had the theme in its palette.
    const absent = { theme: before.theme, readouts: before.readouts };
    void changeRow(APPEARANCE_KEY, { fields: { set: moved, drop, drop_if, absent } })
      .catch((e) => {
        if (appearance.restoreSession === before.restoreSession) return;
        get().pushNotice(t("settings.notice.reopenNotStored", { reason: describeError(e) }));
      })
      .then(() => {
        if (unused && kept !== null) void storeUsed();
      });
    // The theme in force, which under "system" is the observed one rather than a stored
    // choice: a program's DEC 2031 query is answered with what the person can see.
    reportColorScheme();
  },

  readGhostty: () => refreshGhostty(ghosttyHost),

  takeFromGhostty: (field) => get().setAppearance({ [field]: undefined }),

  observeSystemAppearance: (system) => {
    const { appearance, systemAppearance } = get();
    const before = [themeIsDark(appearance.theme, systemAppearance), programsSeeDark(get())];
    set({ systemAppearance: system });
    // A Ghostty config can name one theme for light and another for dark.
    set(withGhostty(ownAppearance(get()), get().ghostty));

    const after = [themeIsDark(appearance.theme, system), programsSeeDark(get())];
    // Nothing is persisted and nothing is reported when neither the theme nor the terminal moved. The OS
    // is observed at startup and on every appearance notification, and most of those
    // say what the last one said; a report per observation would be a settings write
    // and a redraw in every subscribed program for no change at all.
    if (after.some((dark, i) => dark !== before[i])) reportColorScheme();
  },

  setExtensions: (rows) => {
    const before = get().extensions;
    set({ extensions: rows, extensionPalettes: registerExtensionPalettes(rows) });
    // One that is gone cannot be what the workspace is drawn in, as with a deleted palette. One
    // that is only not in use keeps the choice, which holds again once it is agreed to.
    const { themeId } = get().appearance;
    const gone = before.some(
      (b) => themeId.startsWith(`${EXTENSION_HANDLE}${b.id}/`) && !rows.some((r) => r.id === b.id),
    );
    if (gone) get().setAppearance({ themeId: DEFAULT_PALETTE_ID });
  },

  refreshExtensions: async () => {
    try {
      get().setExtensions(await api.extensionList());
    } catch {
      // What was offered stays; the host checks again before anything of it is used.
    }
  },

  saveCustomPalette: (palette) => {
    // Appended after the others with any earlier version of itself removed, so editing a
    // palette keeps its place in the picker rather than moving it to the end.
    const before = get().customPalettes;
    const next = before.map((p) => (p.id === palette.id ? palette : p));
    if (!next.some((p) => p.id === palette.id)) next.push(palette);

    const { registered, rejected } = registerCustomPalettes(next);
    set({ customPalettes: registered });
    if (rejected.length > 0) {
      // Nothing is persisted: the registry now holds what it held before, and the stored
      // list already says that, so the two stay in agreement.
      return rejected[0]!;
    }
    // Best-effort for the same reason as appearance: a settings write must not block the
    // UI, and the palette is already in force in the registry either way.
    void changeRow(CUSTOM_THEMES_KEY, listChange("id", before, registered)).catch(() => {});

    // A palette that brings a background can go from dark to light in one edit, and a DEC 2031
    // subscriber has been told which it is.
    reportSchemeIfMoved();
    return null;
  },

  deleteCustomPalette: (id) => {
    const before = get().customPalettes;
    const { registered } = registerCustomPalettes(before.filter((p) => p.id !== id));
    set({ customPalettes: registered });
    void changeRow(CUSTOM_THEMES_KEY, listChange("id", before, registered)).catch(() => {});

    // One field can name a palette now rather than three. The light/dark pair is gone —
    // sync moves the chrome, and there are only ever two of those — so a deleted palette
    // has exactly one place left to be pointed at from.
    if (get().appearance.themeId === id) get().setAppearance({ themeId: DEFAULT_PALETTE_ID });
  },

  setDisclosure: (disclosure) => {
    set({ disclosure });
    // Written as the bare word rather than as JSON, which is what `parseDisclosure`
    // reads back: this row holds one of three fixed strings, and wrapping it in quotes
    // would make a row someone opens in `sqlite3` harder to read for no gain.
    // Best-effort for the same reason as appearance: a settings write must not block
    // the UI, and the level is already in force in the store either way.
    void writeRow(DISCLOSURE_KEY, () => api.settingsSet(DISCLOSURE_KEY, disclosure)).catch(() => {});
  },

  setKeybinding: (id, keys) => {
    get().setKeybindings({ [id]: keys });
  },

  setKeybindings: (patch) => {
    const keybindings = Object.fromEntries(
      Object.entries({ ...get().keybindings, ...patch }).filter(
        (row): row is [string, string | null] => row[1] !== undefined,
      ),
    );
    set({ keybindings });
    // One write for the whole decision, and of these keys only: another window may have changed
    // others. Best-effort for the same reason as appearance above: a settings write must not
    // block the UI, and the chord is already in force in the store either way.
    const drop = Object.keys(patch).filter((id) => patch[id] === undefined);
    void changeRow(KEYBINDINGS_KEY, { fields: { set: patch, drop } }).catch(() => {});
  },

  resetKeybinding: (id) => {
    // Taken out rather than given the default chord: `id in keybindings` is what tells the
    // editor whether a row has anything to reset.
    get().setKeybindings({ [id]: undefined });
  },

  resetAllKeybindings: () => {
    get().setKeybindings(Object.fromEntries(Object.keys(get().keybindings).map((id) => [id, undefined])));
  },

  setRecordingBinding: (recordingBinding) => set({ recordingBinding }),

  addCustomKeybinding: (binding) => {
    const customKeybindings = [...get().customKeybindings, binding];
    set({ customKeybindings });
    // Best-effort like `setKeybinding`: a settings write must not block a control, and
    // a failed one costs the binding after a restart rather than the binding now.
    void changeRow(CUSTOM_KEYBINDINGS_KEY, { list: { by: "id", put: [binding] } }).catch(() => {});
  },

  removeCustomKeybinding: (id) => {
    set({ customKeybindings: get().customKeybindings.filter((b) => b.id !== id) });
    void changeRow(CUSTOM_KEYBINDINGS_KEY, { list: { by: "id", drop: [{ id }] } }).catch(() => {});
  },

  setPendingKeyPrefix: (pendingKeyPrefix) => set({ pendingKeyPrefix }),

  loadAppearance: async ({ records = true, only } = {}) => {
    // A row left out reads as one that is not there, which every reader below passes over.
    const rowOf = async (key: string) => (only === undefined || only === key ? readRow(key) : null);
    if (only === undefined) {
      // Everything may have been written, so an older read still on its way does not land after.
      rowMoved();
      // Before the appearance record for the same reason the theme registry below is:
      // `reportColorScheme` runs the moment the record lands, and with the system still
      // unobserved a workspace on sync would resolve to the manual theme and answer a
      // program's DEC 2031 query with it — the wrong half of the pair, for one startup.
      //
      // Its own `try`, outside the one below, because a host that cannot answer this must
      // not cost the user their font size. `null` is not assumed to mean dark: it is
      // recorded as unreadable, and Settings says so rather than offering a switch that
      // would never move.
      try {
        set({ systemAppearance: await api.systemAppearance() });
      } catch {
        set({ systemAppearance: "unreadable" });
      }

      // Before the appearance record for the custom palettes' reason below, and in a `try` of its
      // own: a listing that failed must not cost the rest. Settings reads it again and says why.
      try {
        const known = get().extensions;
        const rows = await api.extensionList();
        get().setExtensions(rows);
        for (const { id, problem, off } of rows) {
          // Once, not again each time `settings.toml` is reloaded, and not of one the person switched off.
          if (problem !== null && !off && !known.some((k) => k.id === id && k.problem !== null)) {
            get().pushNotice(t("extensions.notice", { id, why: problem }));
          }
        }
      } catch {
        // Nothing is registered, and a stored palette that resolves to nothing is said below.
      }
    }

    try {
      // Before the appearance record, not after, and the order is load-bearing. The
      // stored `themeId` can name a custom palette, and the picker resolves it the
      // moment the record lands — with the registry still empty a workspace would show
      // the default palette's name against the user's own id for one paint.
      const themes = await rowOf(CUSTOM_THEMES_KEY);
      if (themes) {
        const parsedThemes: unknown = JSON.parse(themes);
        // Checked entry by entry inside `registerCustomPalettes`, for the reason the
        // host list below is checked that way: this value can be edited by hand or
        // written by an older build, and a half-formed palette reaching xterm.js would
        // colour a terminal out of values nobody validated.
        if (Array.isArray(parsedThemes)) {
          const { registered, rejected, migrated } = registerCustomPalettes(parsedThemes);
          // The picker's copy, set from what the registry actually kept rather than from
          // what was stored: a palette that was refused must not appear in a list whose
          // whole purpose is to show what can be applied.
          set({ customPalettes: registered });
          if (rejected.length > 0 && !only) {
            // Said out loud rather than counted silently. A palette that vanishes from
            // the picker after an import, with nothing anywhere saying why, is the
            // failure the registration result exists to prevent. One sentence rather
            // than one per entry: a corrupt file can hold hundreds, and the rail is a
            // few rows before it stops being a rail.
            const more =
              rejected.length > 1 ? ` ${t("store.moreWereAlsoRefused", { n: rejected.length - 1 })}` : "";
            get().pushNotice(
              t("store.customPalettesLoadedRefused", { n: registered.length, first: rejected[0]!, more }),
            );
          }
          if (migrated.length > 0) {
            // The other half of the same rule, and the one spec 20.4 added: these
            // *were* loaded, and something was left behind on the way in. Silence here
            // would be a user opening Settings to find the terminal background they set
            // is not there and nothing anywhere saying where it went.
            const more =
              migrated.length > 1 ? ` ${t("store.moreWereAlsoBroughtForward", { n: migrated.length - 1 })}` : "";
            get().pushNotice(`${migrated[0]}${more}`);

            // And the migration is written back, which is what makes the sentence above
            // an event rather than a fixture. Without this the fused entry stayed on
            // disk and was brought forward again on the next launch, and the next: the
            // user was told their chrome colours had been dropped every time they opened
            // the app, forever, with no action available that would stop it. A notice
            // that cannot be resolved teaches people to ignore the rail it appears on.
            //
            // Only when nothing was refused. `registered` is the list *minus* the
            // entries that failed to validate, so persisting it alongside a rejection
            // would delete a palette the user can still repair by hand — and the
            // rejection notice, which does have an action behind it, would go quiet
            // while the file it names sat there broken. That user keeps both notices
            // until the broken entry is dealt with, which is the honest order to fix
            // them in.
            if (rejected.length === 0) {
              // Best-effort and unawaited, as everywhere else this list is written: the
              // registry is already correct in memory, and a slow settings write must
              // not hold up the first paint.
              // Only those brought forward: another window may have changed one of the others.
              void changeRow(CUSTOM_THEMES_KEY, listChange("id", parsedThemes, registered)).catch(() => {});
            }
          }
        }
      }

      // A guard rather than the early return this used to be. Everything below is
      // stored under its own key, so returning here because nobody had changed a font
      // size meant a workspace on default appearance never got its column width or its
      // clipboard answers back — a remembered permission that quietly forgets itself on
      // some profiles and not others is worse than one that was never offered.
      const raw = await rowOf(APPEARANCE_KEY);
      const { ghosttyConfig } = ownAppearance(get());
      if (raw) {
        const appearance = appearanceFromStored(JSON.parse(raw));
        takeOver(records, () =>
          set(withGhostty(appearance, ghosttyFromStored(get().ghostty, JSON.parse(raw) as Record<string, unknown>))),
        );
        // Switched off in another window, which emptied only its own list.
        if (!appearance.pasteHistory) clearPasteHistory();
        // Told at startup as well as on change: a program that asks before the first
        // chrome change would otherwise be answered with the default rather than the
        // well it is actually drawing on.
        if (!only) reportColorScheme();
        const { unknownChrome } = themeFromStored(JSON.parse(raw) as Record<string, unknown>);
        if (unknownChrome !== null && !only) {
          get().pushNotice(
            t("store.theStoredWindowThemeIs", { jSON: JSON.stringify(unknownChrome) }),
          );
        }

        // A stored palette id that resolves to nothing, said out loud. `findPalette`
        // paints the default, which is the right thing for a workspace that still has
        // to render — and doing it silently is not, because the picker then shows
        // nothing selected against colours nobody chose. Two ways in: a custom palette
        // deleted while another machine's sync had it, and `paper`, which spec 20.4
        // renamed `parchment` because that word now names a chrome.
        const unused = get().extensions.some(
          (x) => x.problem !== null && appearance.themeId.startsWith(`${EXTENSION_HANDLE}${x.id}/`),
        );
        // An extension's that is installed and not in use has had its own notice above.
        // Nor after another window chose it: the palette can be on its way here as well.
        if (!only && !unused && !resolvePalette(appearance.themeId).matched) {
          get().pushNotice(
            t("store.theStoredTerminalPaletteIs", { jSON: JSON.stringify(appearance.themeId), findPalette: findPalette(DEFAULT_PALETTE_ID).name }),
          );
        }
      }

      // Not waited for past this: a config on a disk that does not answer would hold the first pane
      // back. Local files take milliseconds, and what arrives late is still used.
      // After another window's change only where that moved the switch.
      if (!only || (raw && ownAppearance(get()).ghosttyConfig !== ghosttyConfig)) {
        await Promise.race([loadGhostty(ghosttyHost), new Promise((late) => setTimeout(late, 1_000))]);
      }

      // Refused rather than coerced, and said out loud when it is: a row holding
      // anything but the three levels is a level the user asked for and is not getting,
      // and the value most likely to be in there by hand is one asking for a mode this
      // product does not have. `parseDisclosure` writes the sentence; the rail carries
      // it, because Settings is where it is fixed and nobody is there at startup.
      const stored = await rowOf(DISCLOSURE_KEY);
      if (!only || stored !== null) {
        const { level, refused } = parseDisclosure(stored);
        takeOver(records, () => set({ disclosure: level }));
        if (refused) get().pushNotice(refused);
      }

      const width = await rowOf("listColumnWidth");
      const parsedWidth = width ? Number(width) : NaN;
      if (Number.isFinite(parsedWidth)) {
        set({ listColumnWidth: Math.max(220, Math.min(parsedWidth, 640)) });
      }

      // Matched against the two values it writes rather than coerced: `Boolean` on a
      // stored string reads every value except `""` as true, so a row edited by hand would
      // turn into a preference nobody expressed. The pin is
      // not read back: it names a Thread from a previous run, and restoring a frozen
      // subject that no longer exists would open the inspector onto nothing.
      const inspector = await rowOf(INSPECTOR_OPEN_KEY);
      if (inspector === "true" || inspector === "false") {
        set({ inspectorOpen: inspector === "true" });
      }

      // Matched against the two values it writes, for the reason above it.
      const pinned = await rowOf(AGENTS_PANEL_PINNED_KEY);
      if (pinned === "true" || pinned === "false") {
        set({ agentsPanelPinned: pinned === "true" });
      }

      // Matched against the two values it writes, for the reason above it.
      const rail = await rowOf(RAIL_EXPANDED_KEY);
      if (rail === "true" || rail === "false") {
        set({ railExpanded: rail === "true" });
      }

      // Checked element by element rather than cast. These lists decide what a program may do
      // with the clipboard, so a row edited by hand, or written by an older build, must not put
      // something unrecognisable into one and have it compared against a hostname.
      const hostsIn = (json: string): string[] => {
        const parsed: unknown = JSON.parse(json);
        return Array.isArray(parsed) ? parsed.filter((h) => typeof h === "string" && h !== "") : [];
      };
      const hosts = await rowOf(CLIPBOARD_HOSTS_KEY);
      if (hosts) set({ clipboardAllowedHosts: hostsIn(hosts) });
      const readHosts = await rowOf(CLIPBOARD_READ_HOSTS_KEY);
      if (readHosts) set({ clipboardReadHosts: hostsIn(readHosts) });

      // Row by row inside `runRecordsFromStored`, for the reason the host list above is
      // checked that way. A record that cannot be read is dropped rather than repaired,
      // which puts its workflow back to saying it has never been run from Tervin — the
      // one thing that is still true when the record is unreadable.
      const runs = await rowOf(WORKFLOW_RUNS_KEY);
      if (runs) set({ workflowRuns: runRecordsFromStored(JSON.parse(runs)) });

      const bindings = await rowOf(KEYBINDINGS_KEY);
      if (bindings) {
        const parsedBindings: unknown = JSON.parse(bindings);
        // Entry by entry rather than cast, for the same reason as the host list above.
        // A number or an object here would reach `parseChord`, come back null, and sit
        // in `Keymap.invalid` looking like a chord the user mistyped — so anything that
        // is neither a chord nor a deliberate `null` is left out of the merge. An array
        // is rejected outright: `Object.entries` reads one as index-to-value pairs, and
        // a truncated write would arrive as bindings for actions called `0` and `1`.
        if (
          typeof parsedBindings === "object" &&
          parsedBindings !== null &&
          !Array.isArray(parsedBindings)
        ) {
          const keybindings: BindingOverrides = {};
          for (const [id, keys] of Object.entries(parsedBindings)) {
            if (typeof keys === "string" || keys === null) keybindings[id] = keys;
          }
          takeOver(records, () => set({ keybindings }));
        }
      }

      const custom = await rowOf(CUSTOM_KEYBINDINGS_KEY);
      if (custom) {
        const parsedCustom: unknown = JSON.parse(custom);
        // Anything that is not a list is a write this build does not read — the
        // overrides above reject a non-object for the same reason — and each row is
        // then judged on its own, so one unreadable row costs one binding.
        if (Array.isArray(parsedCustom)) {
          set({ customKeybindings: parsedCustom.flatMap(customBindingFromStored) });
        }
      }
    } catch {
      // Corrupt settings fall back to defaults rather than failing startup.
    }

    // Last, so what was just read above is not recorded as a change, and once, until another
    // window adds to it.
    if (only ? only === SETTINGS_HISTORY_KEY && get().settingsHistory !== null : get().settingsHistory === null) {
      try {
        const history = await readRow(SETTINGS_HISTORY_KEY);
        let stored: unknown = [];
        try {
          stored = history ? JSON.parse(history) : [];
        } catch {
          // A row that does not parse holds nothing to lose; the next change replaces it.
        }
        set({ settingsHistory: historyFromStored(stored, get()) });
      } catch {
        // Left null: Settings says the list could not be read, and nothing overwrites it.
      }
    }
  },

  // -------------------------------------------------------------- refreshes

  refreshEnvironment: async () => {
    try {
      const environment = await api.environment();
      // Filtered against what has been dismissed as well as against what is on screen.
      // The backend keeps every sentence it has decided to say this run and returns the
      // whole list every time, so "already shown" is not the same question as "still
      // showing" — and this call happens whenever a shell integration is installed, an
      // alias list is reloaded, or a project is opened. See `dismissedNotices`.
      set((s) => ({
        environment,
        ...codeMapsAt(s, environment.project_root),
        notices: [
          ...s.notices,
          ...environment.notices.filter(
            (n) => !s.notices.includes(n) && !s.dismissedNotices.includes(n),
          ),
        ],
      }));
    } catch (e) {
      get().pushNotice(describeError(e));
    }
  },

  supervisorChanged: () => {
    if (supervisorRead.running) {
      // The read now in flight was asked for before this change, so its answer may
      // predate it. Marked rather than started, and re-run below once it lands.
      supervisorRead.stale = true;
      return;
    }
    const read = () => {
      supervisorRead.running = true;
      supervisorRead.stale = false;
      // `refreshEnvironment` handles its own failure — a read that could not be made
      // leaves the previous answer standing and raises the reason on the rail — so
      // this only has to decide whether to ask again.
      void get()
        .refreshEnvironment()
        .finally(() => {
          supervisorRead.running = false;
          if (supervisorRead.stale) read();
        });
    };
    read();
  },

  refreshWorkspaceDir: async () => {
    try {
      const previous = get().workspaceDir;
      const workspaceDir = await api.workspaceDir();
      set({ workspaceDir });
      // The sentence that was on the rail is a pure function of the listing that put it
      // there, so the old one can be withdrawn without remembering it. `clearNotice`
      // rather than `dismissNotice`: this is Tervin taking back a claim that has stopped
      // being true — the directory was answered for, or emptied, or is another project's
      // — and not the user saying they have read it.
      const withdrawn = previous && workspaceDirNotice(previous);
      if (withdrawn) get().clearNotice(withdrawn);
      const sentence = workspaceDirNotice(workspaceDir);
      if (sentence) get().pushNotice(sentence);
    } catch (e) {
      get().pushNotice(describeError(e));
    }
  },

  answerWorkspaceDir: async (granted) => {
    const listed = get().workspaceDir;
    if (!listed) return;
    try {
      // The project the listing was about, which the host answers for (#492), and the
      // revision of the answer it was read beside (#493).
      await api.workspaceDirConsent(
        granted,
        listed.digest,
        listed.consent_key,
        listed.revision,
      );
    } catch (e) {
      // The host refuses to enable a directory that changed while it was being read.
      // Re-reading is the whole answer: what is on screen becomes what is on disk, and
      // the panel asks again about that.
      get().pushNotice(describeError(e));
    }
    // The answer the command returns is deliberately dropped in favour of a re-read.
    // The rail's sentence is withdrawn by comparison against the listing that raised
    // it, so the listing this replaces has to be the one that was on screen when the
    // button was pressed — storing the command's answer first would leave the old
    // sentence up with nothing left that could take it down.
    await get().refreshWorkspaceDir();
  },

  beginProjectSwitch: () => set((s) => ({ projectSwitches: s.projectSwitches + 1 })),

  adoptProject: async (root) => {
    // Both read before the three round trips below rather than after them, because the
    // claim the rail ends up making is about the moment the root moved: a Thread that
    // ends while `refreshBlocks` is in flight was running when the directory changed
    // under it, which is the whole of what that sentence says about it.
    const running = runningThreads(get());
    const replaced = get().rootMoveNotice;
    // Whether this is a move at all, read from the root that is in force before the
    // patch below replaces it.
    //
    // `follow_project` answers `None` for a root that has not changed and says why —
    // "a window announcing a change nobody made" — but the other two routes here have
    // no equivalent, because neither is asking a question. `chooseProject` passes back
    // whatever `set_project_root` echoed, and the link handler passes back whatever
    // `open_project` returned, and both are the current root when the project picked is
    // the one already open. That is one press: open the palette, choose "Open a
    // different project", pick the project you are in. Announcing a move there is a
    // claim about something nobody did — and worse, the line already on the rail would
    // be cleared to make room for it, so a true sentence about an earlier move is
    // replaced by a false one about this non-move.
    //
    // A null previous root is not a move either. There is no snapshot yet, which means
    // the first `refreshEnvironment` is still in flight and will bring the host's own
    // root — already this one.
    const previousRoot = get().environment?.project_root;
    const moved = previousRoot !== undefined && previousRoot !== root;
    // Patched rather than assembled: the rest of the snapshot is the host's answer about
    // this machine, and a directory change did not alter any of it. Nothing is written
    // when there is no snapshot yet — the first `refreshEnvironment` is still in flight
    // and will bring the host's own root, which is already this one — because the
    // alternative is inventing a shell, a supervisor and an integration list to hang the
    // path off, which is the honesty rule's exact failure.
    set((s) =>
      s.environment
        ? { environment: { ...s.environment, project_root: root }, ...codeMapsAt(s, root) }
        : {},
    );
    // The index is rebuilt on the Rust side; git and Blocks are scoped to the
    // project and would otherwise still describe the previous one.
    await get().refreshGit();
    await get().refreshBlocks();
    // `.tervin/` belongs to a directory, so the previous project's listing — and the
    // answer recorded for it — say nothing about this one.
    await get().refreshWorkspaceDir();
    // And the background work, which was the one thing this list forgot. The index *is*
    // rebuilt on the Rust side — `open_project` calls `reindex_project` — and that walk
    // is a task, so a project change produces a new row. Nothing here read it back, so
    // Tasks went on showing the previous project's index runs and never showed this
    // one's: `cd ~/Projects/resume` and the surface still said
    // `Index ~/Projects/tervin`, three times, with no row for where the
    // reader actually was. Reported as "I am in a new folder and it still shows tervin
    // specific things".
    await get().refreshTasks();
    // The second thing the decision does not license: moving an agent's window in
    // silence. A Thread already running was spawned with a directory and keeps it —
    // nothing re-parents a live process — so what moved is where the *next* one starts.
    // Said only while something is running: with nothing in flight the move is exactly
    // what the tag, the explorer and the status rail now show, and a line for it would be
    // the app narrating its own correctness.
    //
    // And said only when something moved. A rail that was already carrying a line is
    // left carrying it: that sentence is about the move that raised it, which this
    // non-move did not undo.
    if (!moved) return;

    // Whatever was on the rail goes first. It named a root that has just stopped being in
    // force, and two sentences about two different roots is the disagreement this spec
    // exists to remove, arrived at through the one surface meant to explain it.
    if (replaced) get().clearNotice(replaced);
    const sentence = rootMovedNotice(root, running);
    set({ rootMoveNotice: sentence });
    if (sentence) get().pushNotice(sentence);
  },

  followFocusedPane: async (paneId) => {
    const s = get();
    // Only the pane being looked at decides the root. A background pane's `cd` is its
    // own business: re-rooting the window from a pane nobody is watching would move the
    // file index, `@path` completion and the directory the next Thread writes in, with
    // nothing on screen having changed to account for it.
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    if (!tab || tab.activePaneId !== paneId) return;
    const pane = s.panes[paneId];
    if (!pane) return;
    // A remote pane's directory is a path on the other machine. `~/src` over ssh may
    // also exist here and be a different project entirely, so there is nothing local to
    // resolve it against and the host's walk would answer about the wrong tree — the
    // `pane://cwd` listener drops a payload carrying a host for the same reason. This is
    // the case that reason cannot cover: the pane is known to be remote before any
    // payload arrives.
    if (pane.remote) return;
    const cwd = pane.cwd;
    // Asked already, and the host's walk is deterministic: a prompt redraw, a refocus,
    // and a `cd` that came back to where it started are the same question again.
    if (!cwd || cwd === s.followedCwd) return;
    // Recorded before the round trip rather than after it, so two reports arriving
    // together cannot both ask, and so the answer below can tell whether it is still
    // about the directory the window is in.
    set({ followedCwd: cwd });
    // `follow_project_root` is a question that moves the host when the answer is yes:
    // `follow_project` calls `open_project`, which writes `state.project_root`, and only
    // then returns the root. So the switch begins here rather than at the answer.
    //
    // It is said for every asked directory, including the ones that come back `null`,
    // because the window cannot know which until the host has already moved. The cost is
    // one wasted read on a `cd` inside the project already open; the alternative is a
    // surface offering writes during the window where they would land elsewhere.
    get().beginProjectSwitch();
    let root: string | null;
    try {
      root = await api.followProjectRoot(cwd);
    } catch {
      // Nothing on the rail, for the reason `readBlockDiagnostics` gives: this runs when
      // a shell reports a directory rather than when a control is pressed, and a notice
      // rail filling up because a background question did not get an answer is the app
      // shouting about something nobody asked for. No claim went wrong either — the root
      // did not move, and every surface still names the root that is in force.
      //
      // The memo is given back so the same directory can be asked about again the next
      // time this pane reports or is focused. Keeping it would make one failed round
      // trip permanent for as long as the window lives.
      set((st) => (st.followedCwd === cwd ? { followedCwd: null } : {}));
      return;
    }
    // A newer directory was asked about while this answer was in flight. `cd a && cd b`
    // is two round trips and they can finish in either order; adopting this one would
    // root the window at a directory its pane has already left.
    if (get().followedCwd !== cwd) return;
    // `null` is the ordinary answer and not a failure: the cwd is inside the project
    // already open — which is most `cd`s — or the host refused to root the window at
    // `/`, at the home directory, or inside a worktree it cut for a Thread. Nothing
    // moves, and nothing is said about a move that did not happen.
    if (!root) return;
    // Everything a move means — the three reads, and the line the rail gets when a Thread
    // is running — belongs to the one adoption path, so a root reached by `cd` and a root
    // reached from the picker cannot come to differ in what they do or in what they say.
    //
    // The host is asked what the board calls this project as well, because the other routes
    // read the whole environment first and a Task filed under the last project's key is
    // refused. Its answer is taken only while it is about the root in force.
    const adopted = get().adoptProject(root);
    const read = await api.environment().catch(() => null);
    set((st) =>
      st.environment && read?.project_root === st.environment.project_root
        ? { environment: { ...st.environment, project_key: read.project_key } }
        : {},
    );
    await adopted;
  },

  withdrawRootMove: () => {
    const sentence = get().rootMoveNotice;
    if (!sentence) return;
    if (runningThreads(get()).length > 0) return;
    get().clearNotice(sentence);
    set({ rootMoveNotice: null });
  },

  refreshGit: async () => {
    try {
      set({ gitStatus: await api.gitStatus() });
    } catch {
      // Not every project is a repository; that is not an error worth showing.
      set({ gitStatus: null });
    }
    set((s) => ({ gitReads: s.gitReads + 1 }));
  },

  refreshBlocks: async (filter) => {
    const blockFilter = filter ?? get().blockFilter;
    try {
      set({ blocks: await api.blocksQuery(blockFilter), blockFilter });
    } catch (e) {
      get().pushNotice(describeError(e));
    }
  },

  readBlockDiagnostics: async (summaries) => {
    // Which Blocks reported something, read off the summaries the caller handed in. The
    // counts are the parser's own and are on every row, so deciding what to ask about
    // costs nothing and asking about a Block with a clean run costs a round trip.
    const wanted = summaries
      .filter((b) => b.error_count + b.warning_count > 0)
      .filter((b) => !(b.id in get().blockDiagnostics))
      .slice(0, MAX_DIAGNOSTIC_BLOCKS);
    if (wanted.length === 0) return;

    // Sequential rather than `Promise.all`. These are SQLite reads on the host's
    // blocking pool behind a dock the user has just opened, and twelve at once would
    // contend with the query the surface beside them is making for the thing they are
    // actually looking at.
    for (const summary of wanted) {
      try {
        const block = await api.blockGet(summary.id);
        // A row that has been trimmed out from under the listing. Nothing to say: the
        // summary is stale and the next `refreshBlocks` drops it.
        if (!block) continue;
        const read: BlockDiagnostics = {
          blockId: block.id,
          command: block.command,
          threadId: block.thread_id,
          diagnostics: block.parsed.diagnostics,
          onDisk: block.parsed.paths.filter((p) => p.exists).map((p) => p.path),
          ports: block.parsed.ports,
        };
        set((s) => ({ blockDiagnostics: { ...s.blockDiagnostics, [read.blockId]: read } }));
      } catch {
        // Deliberately silent, per the note on the action: this runs on opening a
        // surface, and one unreadable row is a gap in a band rather than something the
        // user did that failed.
      }
    }
  },

  noteBlockStarted: (paneId, blockId, command) =>
    set((s) => ({
      runningBlocks: {
        ...s.runningBlocks,
        [blockId]: { blockId, paneId, command, startedAt: Date.now() },
      },
    })),

  noteBlockFinished: (blockId, status) =>
    set((s) => {
      // The overwhelmingly common finish is for a Block this never saw start — every
      // command run before the pane subscribed, and every one in a pane whose terminal
      // has since gone. Returning the same object keeps that case free of a rerender.
      const ran = s.runningBlocks[blockId];
      if (!ran) return {};
      const runningBlocks = { ...s.runningBlocks };
      delete runningBlocks[blockId];

      // Nothing to mark when the pane is on screen: the shell has just printed the
      // result where the user is already looking. Everywhere else the marker is the
      // whole point — the tab dropped straight back to its resting state when the
      // command ended, so a tab that had been working for thirty seconds became
      // indistinguishable from one that had never run anything.
      if (visiblePanes(s).includes(ran.paneId)) return { runningBlocks };

      // Deleted before it is written, so that a pane finishing a second command moves to
      // the end of the record rather than being updated where it already sat. The order
      // of this object is read as recency — `finishedElsewhere` in `App.tsx` names the
      // last entry as the newest finish — and a spread over an existing key keeps that
      // key's original position, which is the one case where insertion order and the
      // order things happened come apart. The cost of losing that was not a wrong word
      // in a sentence but no sentence at all: the announcement came out byte-identical
      // to the one already in the live region, so a screen reader read nothing.
      const finishedBlocks = { ...s.finishedBlocks };
      delete finishedBlocks[ran.paneId];
      finishedBlocks[ran.paneId] = {
        blockId,
        paneId: ran.paneId,
        command: ran.command,
        status,
      };
      return { runningBlocks, finishedBlocks };
    }),

  clearRunningBlocks: (paneId) =>
    set((s) => {
      const ids = Object.keys(s.runningBlocks).filter(
        (id) => s.runningBlocks[id]!.paneId === paneId,
      );
      if (ids.length === 0) return {};
      const runningBlocks = { ...s.runningBlocks };
      for (const id of ids) delete runningBlocks[id];
      return { runningBlocks };
    }),

  // ------------------------------------------------------------------- tasks

  refreshTasks: async () => {
    try {
      set({ tasks: (await api.tasksList()).slice(0, MAX_MIRRORED_TASKS) });
    } catch (e) {
      // Said, not swallowed. Background work that cannot be listed is background work
      // the Deck shows nothing for and the rail says nothing about, which on screen is
      // indistinguishable from a session that has done none — and the index walk this
      // hides is the one that decides whether `@path` completion finds anything.
      get().pushNotice(
        t("store.tervinCouldNotReadWhat", { reason: describeError(e) }),
      );
    }
  },

  noteTaskChanged: (task) =>
    set((s) => {
      const at = s.tasks.findIndex((t) => t.id === task.id);
      if (at >= 0) {
        const tasks = [...s.tasks];
        tasks[at] = task;
        return { tasks };
      }
      return { tasks: [task, ...s.tasks].slice(0, MAX_MIRRORED_TASKS) };
    }),

  // --------------------------------------------------------------- clipboard

  requestClipboardWrite: (request) => {
    const state = get();
    const where = describeHost(request.host);

    if (state.appearance.clipboardWrites === "deny") {
      state.pushNotice(
        t("store.aProgramOnAskedTo", { where, bytes: request.bytes }),
      );
      return;
    }

    if (state.clipboardAllowedHosts.includes(request.host)) {
      // Read again first: another window may have revoked this host since this one read the
      // list (#330). Not allowed any more, or unreadable, is asked about.
      void readRow(CLIPBOARD_HOSTS_KEY)
        .then((json) => {
          const hosts: unknown = json ? JSON.parse(json) : [];
          return Array.isArray(hosts) && hosts.includes(request.host);
        })
        .catch(() => false)
        .then((allowed) => {
          if (allowed) writeAllowed();
          else {
            set((s) => ({
              clipboardAllowedHosts: s.clipboardAllowedHosts.filter((h) => h !== request.host),
            }));
            get().requestClipboardWrite(request);
          }
        });
      return;
    }

    function writeAllowed() {
      // Said after the write rather than alongside it, and saying which of the two things
      // happened. The clipboard changing without anyone touching it has to be reported —
      // this line is also the only route to the control that undoes the standing answer —
      // but a refused write reported as a successful one leaves someone about to paste
      // something that is not there.
      //
      // One sentence per host: `pushNotice` drops a repeat, so a program writing in a
      // loop stays at one entry rather than filling the rail.
      void writeSystemClipboard(request.text).then((written) => {
        get().pushNotice(
          written
            ? t("store.aProgramOnWroteTo", { where })
            : t("store.aProgramOnAskedTo2", { where, bytes: request.bytes }),
        );
      });
    }

    set((s) => {
      const queued = [
        ...s.clipboardRequests,
        { ...request, id: crypto.randomUUID() },
      ];
      return {
        clipboardRequests: queued.slice(-MAX_CLIPBOARD_REQUESTS),
      };
    });
  },

  answerClipboardRequest: (id, allow, remember) => {
    const request = get().clipboardRequests.find((r) => r.id === id);
    // Gone already — the pane closed, or the cap dropped it. Nothing was written for
    // it, which is the answer a request that fell off the list has always had.
    if (!request) return;

    set((s) => ({ clipboardRequests: s.clipboardRequests.filter((r) => r.id !== id) }));
    if (!allow) return;

    // Silent when it works: the question was on screen a moment ago and Allow was
    // pressed, so a notice saying the answer was carried out is noise. A refusal is the
    // opposite — nothing on screen would otherwise contradict the belief that the payload
    // is on the pasteboard, and the next paste is where that gets discovered.
    void writeSystemClipboard(request.text).then((written) => {
      if (written) return;
      get().pushNotice(
        t("store.theClipboardWriteFromWas", { host: describeHost(request.host) }),
      );
    });
    // No standing answer for a host nobody could name: it would cover every such pane.
    if (!remember || request.host === "") return;

    set((s) => {
      if (s.clipboardAllowedHosts.includes(request.host)) return {};
      const clipboardAllowedHosts = [...s.clipboardAllowedHosts, request.host];
      // This one only: the rest of an old list would allow again a host another window took out.
      void changeRow(CLIPBOARD_HOSTS_KEY, { list: { by: null, put: [request.host] } }).catch(() => {});
      return { clipboardAllowedHosts };
    });
  },

  forgetClipboardHost: (host) =>
    set((s) => {
      if (!s.clipboardAllowedHosts.includes(host)) return {};
      const clipboardAllowedHosts = s.clipboardAllowedHosts.filter((h) => h !== host);
      void changeRow(CLIPBOARD_HOSTS_KEY, { list: { by: null, drop: [host] } }).catch(() => {});
      return { clipboardAllowedHosts };
    }),

  noteClipboardReadAsked: (paneId, { id, host, bytes }) =>
    set((s) => ({
      clipboardReads: [...s.clipboardReads, { id: `read-${id}`, paneId, host, question: id, bytes }],
    })),

  noteClipboardReadRefused: (paneId, { reason }) => {
    const at = paneWords(get(), paneId);
    if (at) get().pushNotice(t("clipboardRead.refused", { at, why: t(`clipboardRead.why.${reason}`) }));
  },

  answerClipboardRead: (id, yes) => {
    const read = get().clipboardReads.find((r) => r.id === id);
    if (!read) return;
    set((s) => ({ clipboardReads: s.clipboardReads.filter((r) => r.id !== id) }));
    void api.clipboardReadAnswer(read.question, yes).catch((e) => get().pushNotice(describeError(e)));
    if (!yes || read.bytes !== null) return;
    // Shown once it is stored: the host asks the stored row, so a list ahead of it would be untrue.
    void changeRow(CLIPBOARD_READ_HOSTS_KEY, { list: { by: null, put: [read.host] } }).then(
      () => set((s) => ({ clipboardReadHosts: [...new Set([...s.clipboardReadHosts, read.host])] })),
      (e) => get().pushNotice(describeError(e)),
    );
  },

  forgetClipboardReadHost: (host) => {
    void changeRow(CLIPBOARD_READ_HOSTS_KEY, { list: { by: null, drop: [host] } }).then(
      () => set((s) => ({ clipboardReadHosts: s.clipboardReadHosts.filter((h) => h !== host) })),
      (e) => get().pushNotice(describeError(e)),
    );
  },

  refreshTerminalProfiles: async () => {
    try {
      const terminalProfiles = await api.terminalProfiles();
      set({
        terminalProfiles,
        defaultTerminalLaunch: await resolveDefaultLaunch(terminalProfiles),
      });
      return true;
    } catch (e) {
      get().pushNotice(describeError(e));
      return false;
    }
  },

  saveTerminalProfiles: async (profiles, defaultProfile) => {
    try {
      const path = await api.terminalProfilesSave(profiles, defaultProfile);
      const terminalProfiles: api.TerminalProfileConfig = {
        path,
        default_profile: defaultProfile,
        profiles,
      };
      set({
        terminalProfiles,
        defaultTerminalLaunch: await resolveDefaultLaunch(terminalProfiles),
      });
      return path;
    } catch (e) {
      // The host's refusals are sentences about what was typed — arguments with no
      // program to pass them to, a duplicate id — so they are shown as written.
      get().pushNotice(describeError(e));
      return null;
    }
  },

  launchTerminalProfile: async (id, cwd) => {
    const profile = get().terminalProfiles?.profiles.find((p) => p.id === id);
    if (!profile) {
      get().pushNotice(t("store.thereIsNoTerminalProfile", { id }));
      return;
    }
    let launch: api.TerminalLaunch;
    try {
      launch = await api.terminalProfileLaunchSpec(id, cwd ?? null);
    } catch (e) {
      get().pushNotice(describeError(e));
      return;
    }
    get().addPane({
      id: crypto.randomUUID(),
      title: profile.name,
      cwd: launch.cwd ?? get().environment?.project_root ?? ".",
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
      // Absent when the profile names no program, which is how `pty_spawn` is asked
      // for the login shell. Spelling it as `undefined` rather than `null` matters:
      // `SpawnRequest.program` is an `Option`, and the pane record is what a saved
      // session is built from.
      ...(launch.program ? { program: launch.program, args: launch.args } : {}),
      ...(launch.env.length > 0 ? { env: launch.env } : {}),
      ...(reachesHost(launch.program) ? { remote: true, sshProfile: profile.name } : {}),
      profileId: profile.id,
      ...paneOverrides(profile),
    });
  },

  refreshLayouts: async () => {
    let rows: [string, string][];
    try {
      rows = await api.workspaceList();
    } catch (e) {
      get().pushNotice(describeError(e));
      return;
    }

    const configurations: LaunchConfiguration[] = [];
    const unreadable: string[] = [];
    for (const [id, name] of rows) {
      // The saved session lives in this table too, and it is not one of these.
      if (!isLayoutId(id)) continue;
      let config: LaunchConfiguration | null = null;
      try {
        config = parseLayout(id, name, await api.workspaceLoad(id));
      } catch (e) {
        unreadable.push(t("store.couldNotBeRead", { name: name || id, reason: describeError(e) }));
        continue;
      }
      if (config) configurations.push(config);
      // Named rather than skipped: a row the user saved and cannot see is a row they
      // will save again, and then wonder why there are two.
      else
        unreadable.push(
          t("store.isStoredAsALaunch", { name: name || id }),
        );
    }
    set({ layouts: { configurations, unreadable } });
  },

  saveLayout: async (name, commands, tabId, extras = {}) => {
    const trimmed = name.trim();
    if (!trimmed) {
      get().pushNotice(t("store.aLaunchConfigurationNeedsA"));
      return false;
    }

    const refused = unsavable(extras);
    if (refused) {
      get().pushNotice(refused);
      return false;
    }

    const here = fromWorkspace(get(), {
      id: newLayoutId(),
      name: trimmed,
      savedAt: new Date().toISOString(),
      commands,
      projectRoot: get().environment?.project_root ?? null,
      tabId,
    });
    const config = withExtras(here, commands, extras);
    // `buildSnapshot` keeps only the panes a fresh shell can be started in, so a
    // workspace of nothing but agent panes produces an empty document. Saving it would
    // put a row in the list that opens nothing.
    if (config.panes.length === 0) {
      get().pushNotice(
        t("store.thereIsNothingHereThat"),
      );
      return false;
    }

    try {
      await api.workspaceSave(config.id, config.name, JSON.stringify(config));
    } catch (e) {
      get().pushNotice(describeError(e));
      return false;
    }
    set((s) => ({
      layouts: {
        configurations: [config, ...(s.layouts?.configurations ?? [])],
        unreadable: s.layouts?.unreadable ?? [],
      },
    }));
    return true;
  },

  forgetLayout: async (id) => {
    try {
      await api.workspaceDelete(id);
    } catch (e) {
      get().pushNotice(describeError(e));
      return;
    }
    set((s) => ({
      layouts: {
        configurations: (s.layouts?.configurations ?? []).filter((c) => c.id !== id),
        unreadable: s.layouts?.unreadable ?? [],
      },
    }));
  },

  openLayout: (layout) => {
    // The one door every caller uses, so none can open a template with its questions unasked.
    if (asksFirst(layout)) {
      set({ tabTemplate: layout });
      return;
    }
    const [config, ...others] = byWindow(layout);
    for (const other of others) {
      // Said in full now: the project is the process's, and can be another one once that window reads.
      const project = get().environment?.project_root ?? null;
      const opening: WindowOpening = { layout: pinned(other, project), root: project };
      void api.windowNew(JSON.stringify(opening)).catch((e: unknown) => get().pushNotice(describeError(e)));
    }
    // `null` rather than `[]` when the set has not been read: an unread file is not an
    // empty one, and the difference is the difference between saying nothing and saying
    // every profile has been deleted.
    const known = get().terminalProfiles?.profiles.map((p) => p.id) ?? null;
    const fallbackCwd = get().environment?.project_root ?? ".";
    const created: Pane[] = [];
    // Against the project the window is in now, so a layout saved in one clone opens in
    // this one's directories (spec 051, US7).
    const plan = toTabs(
      config,
      known,
      (saved) => {
        const pane = paneFromSaved(saved, get().terminalProfiles, fallbackCwd);
        created.push(pane);
        return pane.id;
      },
      get().environment?.project_root ?? null,
    );

    if (plan.tabs.length === 0) {
      get().pushNotice(
        t("store.describesNoPaneThatCan", { name: config.name }),
      );
      return;
    }

    // Only the panes a tab ended up holding. `planRestore` drops the rest, and a record
    // for a pane no tree references would be a shell nothing ever renders.
    const used = new Set(plan.panes.map((p) => p.newId));
    const panes: Record<string, Pane> = {};
    for (const pane of created) {
      if (used.has(pane.id)) panes[pane.id] = pane;
    }

    const opened: Tab[] = plan.tabs.map((tab) => ({
      id: nextTabId(),
      title: tab.title,
      titlePinned: tab.titlePinned,
      root: tab.root,
      activePaneId: tab.activePaneId,
      zoomedPaneId: null,
    }));

    const placed = placedAgain(plan.tabs, opened).tabs;
    set((s) => ({
      tabs: [...s.tabs, ...placed],
      panes: { ...s.panes, ...panes },
      // The tab the configuration was saved looking at, so opening one lands where it
      // was left rather than on whichever tab happens to be last.
      activeTabId: opened[plan.activeTabIndex]?.id ?? opened[0]?.id ?? s.activeTabId,
    }));

    // After the panes exist, so the sentence arrives beside the thing it is about.
    plan.missingProfiles.forEach((sentence) => get().pushNotice(sentence));
  },

  clearPendingCommand: (paneId) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane?.pendingCommand && !pane?.restoredAgent && !pane?.offerHeld) return {};
      const { pendingCommand: _typed, restoredAgent: _said, offerHeld: _offered, ...rest } = pane;
      return { panes: { ...s.panes, [paneId]: rest } };
    }),

  setPendingCommand: (paneId, command) =>
    set((s) => {
      const pane = s.panes[paneId];
      if (!pane) return {};
      return { panes: { ...s.panes, [paneId]: { ...pane, pendingCommand: command } } };
    }),

  refreshAgentProfiles: async () => {
    try {
      const agents = await api.agentsOverview();
      set((s) => {
        // A selection survives only if the file still has that profile. `agents.toml`
        // can now be edited while one is selected, and a selection naming a profile
        // that is gone would be sent to `thread_start` and refused there — with the
        // picker still showing the name, which is the worst version of it.
        const kept =
          s.activeProfileId && agents.profiles.some((p) => p.id === s.activeProfileId)
            ? s.activeProfileId
            : null;
        const activeProfileId =
          kept ?? agents.default_profile ?? agents.profiles[0]?.id ?? null;
        // Landing on a different profile can mean landing on a different runtime, whose
        // model and effort names need not mean anything to it. Cleared for the same
        // reason `setActiveProfile` clears them.
        return activeProfileId === s.activeProfileId
          ? { agents }
          : { agents, activeProfileId, activeModel: "", activeEffort: "", activeMode: "" };
      });
      return true;
    } catch (e) {
      get().pushNotice(describeError(e));
      return false;
    }
  },

  refreshAgents: async () => {
    // Profiles reach the screen before discovery, which may be slow or fail. Fetched
    // together, one failed probe took the profiles down with it and the user was
    // told they had none.
    if (!(await get().refreshAgentProfiles())) return;

    try {
      const agentsDiscovery = await api.agentsDiscovery();
      set((st) => {
        // **Discovery is the first moment a default selection can be checked.** The
        // profiles above are read from `agents.toml`, which is written at first run
        // whatever the machine holds, so on a machine with no agent on it the default was
        // a Claude Code profile and the whole window then said Claude Code — the top bar,
        // the composer, the footer, a Start Thread button — while the status rail
        // underneath said `claude` is not installed. Both halves from this store, in the
        // same render, with the confident one on top.
        //
        // Only a default is dropped, and only one this store chose. A profile the user
        // picked stays picked: registering an agent before installing it is reasonable,
        // and starting a Thread on it reports the binary it could not run, which is a
        // better answer than a row that vanishes. `failure-modes.e2e.ts` holds that line.
        const chosen = st.activeProfileId
          ? (st.agents?.profiles.find((p) => p.id === st.activeProfileId) ?? null)
          : null;
        const defaulted = chosen !== null && !st.profileChosenByUser;
        const stillThere =
          chosen !== null && runtimeIsInstalled(agentsDiscovery, chosen.runtime_id);
        return defaulted && !stillThere
          ? { agentsDiscovery, activeProfileId: null, activeModel: "", activeEffort: "", activeMode: "" }
          : { agentsDiscovery };
      });
      // Discovery fills the adapters' catalogues. Read them through the existing
      // overview, but merge only launch choices: reselecting a profile here would
      // restore a default discovery just cleared. Ignore this overview's response
      // if profiles or discovery changed while it was being read.
      const previousAgents = get().agents;
      const overview = await api.agentsOverview();
      set((st) =>
        previousAgents && st.agents === previousAgents && st.agentsDiscovery === agentsDiscovery
          ? { agents: { ...previousAgents, launch_options: overview.launch_options } }
          : {},
      );
    } catch (e) {
      // Said, not swallowed — but the profiles above stay exactly where they are.
      get().pushNotice(describeError(e));
    }
  },

  refreshAgentsUnclassified: async () => {
    try {
      set({ agentsUnclassified: await api.agentsUnclassified() });
    } catch (e) {
      // Said, and the previous count left where it was rather than replaced with an
      // empty list. An empty list here reads as "nothing was dropped", which is the one
      // thing a failed read is not evidence of.
      get().pushNotice(describeError(e));
    }
  },

  refreshApprovals: async () => {
    const read = ++approvalReads.asked;
    try {
      const pending = await api.rulesPending();
      // A slower read describes an earlier moment than the list already on screen.
      if (read < approvalReads.applied) return;
      approvalReads.applied = read;
      // A read asked for before this one is dropped above, so an older answer needs no guard.
      for (const [id, at] of approvalReads.ended) if (at < read) approvalReads.ended.delete(id);
      set({ pendingApprovals: pending.filter((r) => !approvalReads.ended.has(r.id)) });
    } catch (e) {
      // Said, not swallowed, and the list is left exactly where it was. This is the
      // read that tells the workspace an agent is stopped waiting on the user: a failure
      // here shows up as no sheet, no permission card and no `waiting` count, which is
      // indistinguishable on screen from nothing having been asked. `pushNotice` keeps
      // one copy of a repeated message, so a backend that is failing every event does
      // not turn the rail into a log.
      get().pushNotice(
        // Nothing here about what was decided: this read also follows an answer.
        t("store.tervinCouldNotReadIts", { reason: describeError(e) }),
      );
    }
  },

  alwaysDeny: async (request) => {
    try {
      // A press whose answer failed left its rule behind, and a second press needs no second.
      const denied = (await api.rulesList()).some(
        (r) =>
          r.source === "user" &&
          r.effect === "deny" &&
          r.pattern.match === "exact" &&
          r.pattern.command === request.action,
      );
      if (!denied) {
        await api.rulesAdd({
          name: t("approval.alwaysDeny.name"),
          pattern: { match: "exact", command: request.action },
          effect: "deny",
          reason: t("approval.alwaysDeny.reason"),
        });
        set((s) => ({ rulesAdded: s.rulesAdded + 1 }));
      }
    } catch (e) {
      // No rule, so no answer either: the request stays, and the person sees why.
      get().pushNotice(describeError(e));
      return false;
    }
    return get().resolveApproval(request.id, {
      outcome: "deny",
      reason: t("approval.alwaysDeny.reason"),
    });
  },

  resolveApproval: async (requestId, outcome) => {
    try {
      const answered = await api.rulesResolve(requestId, outcome);
      if (answered.notice) get().pushNotice(answered.notice);
      // On the rail, because the request is no longer pending and the sheet that would say so
      // closes on the refresh below (#500, #501).
      if (answered.result === "undelivered") {
        get().pushNotice(t("approval.notConfirmed.undelivered"));
      }
      if (answered.result === "unknown") get().pushNotice(t("approval.notConfirmed.unknown"));
      if (answered.result === "re_evaluate") get().pushNotice(t("approval.notConfirmed.reEvaluate"));
      // Published before the refresh below, so a caller waiting on this request hears
      // the answer at the moment the host gives it rather than one round trip later.
      // `result` goes through as the host wrote it: a word this build does not know is
      // still a word the waiter can name, and turning it into a guess here is how a
      // question ends up recorded as answered when nobody knows what the answer was.
      const answer: ApprovalAnswer = {
        requestId,
        result: answered.result,
        command: answered.command,
        origin: answered.origin ?? null,
        ...(answered.recorded === undefined ? {} : { recorded: answered.recorded }),
      };
      set((s) => ({ lastApprovalAnswer: answer, ...withoutEnded(s, requestId, answer.result) }));
      // Asked for as well: what is still pending is the rules engine's set, and an outcome can
      // do more to it than remove one row — a scope wider than `once` also leaves a grant behind.
      await get().refreshApprovals();
      // This request's own answer: another resolved meanwhile has replaced the store's.
      return answer;
    } catch (e) {
      // The request stays pending on a failure, which is the honest end state: nothing
      // was decided, so the gate is still up and the sheet is still asking.
      get().pushNotice(describeError(e));
      return false;
    }
  },

  noteApprovalAnswered: async (requestId, result, command, origin = null) => {
    // Published before the refresh, exactly as `resolveApproval` does it, so a waiter
    // hears the answer at the moment it arrives rather than one round trip later.
    set((s) => ({
      lastApprovalAnswer: { requestId, result, command, origin },
      ...withoutEnded(s, requestId, result),
    }));
    await get().refreshApprovals();
  },

  noteStepRun: (stepRun) => {
    set({ stepRun });
    // The one place a run is written down, and it is here rather than in whichever
    // surface started it: a sequence outlives the panel it was started from — that is
    // the whole reason `describeStepRun` also goes to the notice rail — and a surface
    // that had been closed would file nothing. `lastRunOf` refuses a run that has not
    // finished and one with no file behind it, so this needs no condition of its own.
    const record = stepRun && lastRunOf(stepRun);
    if (!stepRun?.origin || !record) return;
    const workflowRuns = withRunRecord(
      get().workflowRuns,
      originKey(stepRun.origin),
      record,
      MAX_WORKFLOW_RUN_RECORDS,
    );
    set({ workflowRuns });
    // Best-effort and unawaited, as every other settings write here is: the table is
    // already correct in memory, and a slow write must not hold up the sentence the
    // surface is about to draw about a run that has just ended.
    void api.settingsSet(WORKFLOW_RUNS_KEY, JSON.stringify(workflowRuns)).catch(() => {});
  },

  // Switching profile can switch runtime, and the previous runtime's model alias
  // may mean nothing to the new one. Cleared rather than carried, so a stale
  // selection cannot be sent to a runtime that would reject or misread it.
  setActiveProfile: (activeProfileId) =>
    // `profileChosenByUser`: this is the only caller a person reaches, so it is the only
    // place that flag becomes true. It is what stops discovery from clearing a profile
    // somebody picked knowing the binary was not there yet.
    set({
      activeProfileId,
      profileChosenByUser: true,
      activeModel: "",
      activeEffort: "",
      activeMode: "",
    }),
  setActiveModel: (activeModel) => set({ activeModel }),
  setActiveEffort: (activeEffort) => set({ activeEffort }),
  setActiveMode: (activeMode) => set({ activeMode }),
  setActiveCwd: (activeCwd) => set({ activeCwd }),

  // Deselecting is the whole mechanism: the composer starts a Thread when none is
  // selected and continues one when it is. Without a way back to "none", a running
  // Thread could not be left, so a second one could not be started at all.
  startNewThread: () => set({ activeThreadId: null }),

  // ---------------------------------------------------------------- threads

  upsertThread: (thread) => {
    // Read before the write and removed by it. `set` is synchronous and this is the only
    // pair of statements in the store that touches one bucket, so the bucket read here
    // is the bucket the write below takes out — and reading it after would be reading a
    // map it is no longer in.
    const held = get().heldThreadEvents[thread.id] ?? null;
    set((s) => ({
      threads: {
        ...s.threads,
        [thread.id]: {
          ...s.threads[thread.id],
          ...thread,
          ...(s.threads[thread.id]
            ? { kept: undefined, olderUnread: !historyRead(s.threads[thread.id]!) }
            : {}),
          // A registry answer is newer than a second registration of the same launch (#397).
          ...(s.threads[thread.id]?.info
            ? {
                info: s.threads[thread.id]!.info,
                capabilities: s.threads[thread.id]!.capabilities,
                permissions: s.threads[thread.id]!.permissions,
              }
            : {}),
          // The host announcement and the composer's response both register a
          // launch. Any live state already observed is newer than their `starting`;
          // a duplicate registration must not restart a completed Thread. A disk
          // snapshot has no such authority over a newly announced live session.
          state:
            thread.state === "starting" &&
            !s.threads[thread.id]?.storedOnly &&
            !s.threads[thread.id]?.interruptedByRestart
              ? (s.threads[thread.id]?.state ?? thread.state)
              : thread.state,
          // Held first, because held is the *earliest* — these are the events that
          // arrived while the call registering the Thread was still returning. And
          // spelled out rather than left to the spread, which is what made this the
          // second half of the defect: every caller passes `events: []`, so the merge
          // wrote an empty array over anything that had already landed.
          events: withHeldFirst(held, [...(s.threads[thread.id]?.events ?? []), ...thread.events]),
        },
      },
      heldThreadEvents: withoutHeld(s.heldThreadEvents, thread.id),
      activeThreadId: s.activeThreadId ?? thread.id,
    }));
    if (held) reportHeld(get(), held, thread.id, thread.title);
  },

  observeThread: (thread, windowPaneId = null) => {
    // The same read-then-write as `upsertThread`, and here it is belt and braces rather
    // than the fix: the host emits `thread://observed` before this Thread's events, so a
    // bucket should not exist. Should-not is not the same claim as cannot, and this path
    // costs one lookup to stop being the one that quietly loses them if it ever is.
    const held = get().heldThreadEvents[thread.id] ?? null;
    set((s) => {
      const existing = s.threads[thread.id];
      // The link the other way, which was declared on `Pane` from the beginning and
      // never written by anything. Without it a pane knows it is running an agent only
      // in the sense that the agent's output is on its screen: nothing in the workspace
      // could get from the terminal you are typing in to the Thread recording it, and
      // "which agent is this" was a question you answered by reading the scrollback.
      //
      // Only when the translation actually resolved. A pane record left pointing at a
      // Thread because the id happened to be non-null would offer a route to a timeline
      // belonging to some other session.
      const linked = windowPaneId && s.panes[windowPaneId];
      return {
        panes: linked
          ? { ...s.panes, [windowPaneId]: { ...s.panes[windowPaneId]!, threadId: thread.id } }
          : s.panes,
        threads: {
          ...s.threads,
          [thread.id]: {
            id: thread.id,
            profileId: existing?.profileId ?? "",
            runtimeId: thread.agent.runtime_id,
            displayName: thread.agent.display_name || existing?.displayName,
            // The same fallback the history path already had, and this path did not.
            // `task_title` is a `String` on the wire rather than an `Option`, so a
            // Thread with no title reaches here as `""` — which is not null and so
            // survives every `??` — and the Deck drew it as a row with a dot, a state
            // and no identity at all. The rename field showed the name because it is
            // seeded from elsewhere, which is what made this read as a drawing bug
            // rather than as the empty string it is. Trimmed, because a title of one
            // space is the same absence wearing a different value.
            title: thread.task_title.trim() || existing?.title || "Thread",
            state: thread.state,
            // Held first, for `upsertThread`'s reason: the bucket holds this Thread's
            // earliest events, so they belong in front of whatever the record already had.
            events: withHeldFirst(held, existing?.events ?? []),
            // With what is not in them, which an observation knows nothing about.
            eventsCut: existing?.eventsCut,
            eventsOmitted: existing?.eventsOmitted,
            eventsBefore: existing?.eventsBefore,
            eventsUnreadable: existing?.eventsUnreadable,
            // Null on purpose: there is no session to ask, and inventing them would
            // put controls on screen that cannot work.
            capabilities: null,
            permissions: null,
            info: existing?.info ?? null,
            paneId: thread.pane_id,
            // Kept from the previous observation when this one could not resolve: an
            // agent emits its lifecycle many times, and a translation that failed once
            // — a pane mid-remount, a handle not yet registered — must not retract a
            // route that was already established for the same session.
            windowPaneId: windowPaneId ?? existing?.windowPaneId ?? null,
            // Kept from the last observation that carried one, for the reason the pane is.
            resumeId: thread.resume_id ?? existing?.resumeId ?? null,
          },
        },
        heldThreadEvents: withoutHeld(s.heldThreadEvents, thread.id),
        // Not selected automatically. An agent starting in a pane must not yank the
        // surface out from under someone mid-task.
        activeThreadId: s.activeThreadId,
      };
    });
    if (held) reportHeld(get(), held, thread.id, thread.task_title.trim() || "Thread");
  },

  appendThreadEvent: (event) => {
    if (event.thread_id && !get().threads[event.thread_id]) lookFor(event.thread_id);
    set((s) => {
      if (!event.thread_id) return {};
      const existing = s.threads[event.thread_id];
      // Held rather than dropped. This return used to be `{}`, and what it discarded was
      // a Thread's opening events — the ones that arrive between `thread_start` spawning
      // its drain task and its response reaching the window. See
      // {@link WorkspaceState.heldThreadEvents}: what does not fit is reported, and what
      // fits is delivered by the registration that follows.
      if (!existing) return holdThreadEvent(s, event.thread_id, event);
      // Persisted before it is broadcast, so a history read can have installed it first (#394).
      if (existing.events.some((e) => e.id === event.id)) return {};

      // A proposed plan stops the agent and waits on a person, so it is said out
      // loud rather than left to be noticed. Deliberately a notice and a badge
      // rather than switching surface: taking someone off the terminal mid-keystroke
      // to show them something is worse than telling them it is there.
      //
      // The chord is looked up rather than written out. It was written out, as `⌘2`,
      // and `⌘2` is Agents: the notice sent everyone who pressed it to the wrong
      // surface, and it kept doing so because a literal cannot go stale in a way a
      // test can see.
      // Once, as `pushNotice` does: the rail keys its rows by their text and clears
      // them by it, so the same sentence twice is two rows React cannot tell apart and
      // one dismissal that takes both.
      // A list with something done is the agent keeping its place, not a plan to read (#987).
      const proposes =
        event.payload.type === "plan.proposed" &&
        !(Array.isArray(event.payload.steps) && event.payload.steps.some((step: { status?: unknown }) => step?.status === "completed"));
      const planNotice = proposes ? planReadyNotice() : null;
      const notices =
        planNotice !== null && !s.notices.includes(planNotice)
          ? [...s.notices, planNotice]
          : s.notices;

      // The token series, appended before the event joins the timeline: what this
      // snapshot adds is measured against the newest one already there, and adding the
      // event first would measure it against itself.
      //
      // Null where the snapshot reported no tokens at all, and the spread then writes
      // nothing — which is what keeps an absent key meaning *nothing was reported* rather
      // than *nothing was spent*.
      const cost =
        event.payload.type === "cost.updated"
          ? withCostPoint(s.costPoints, event.thread_id, existing.events, event)
          : null;

      const held = withinCap(withEvent(existing.events, event), existing.eventsBefore ?? null);
      return {
        notices,
        ...(cost ?? {}),
        threads: {
          ...s.threads,
          [event.thread_id]: {
            ...existing,
            events: held.events,
            ...(held.omitted > 0 && {
              eventsOmitted: (existing.eventsOmitted ?? 0) + held.omitted,
              eventsBefore: held.before,
            }),
          },
        },
      };
    });
  },

  noteEventUnstored: (threadId, eventId) =>
    set((s) => {
      const mark = (events: api.TervinEvent[]) =>
        events.map((e) => (e.id === eventId ? { ...e, unstored: true as const } : e));
      const thread = s.threads[threadId];
      const held = s.heldThreadEvents[threadId];
      return {
        ...(thread && { threads: { ...s.threads, [threadId]: { ...thread, events: mark(thread.events) } } }),
        ...(held && {
          heldThreadEvents: { ...s.heldThreadEvents, [threadId]: { ...held, events: mark(held.events) } },
        }),
      };
    }),

  setThreadState: (threadId, state) => {
    // Held rather than dropped, for the events' reason and one of its own. `thread://state`
    // crosses on the same task and in the same race, and the state that loses it is
    // frequently the *last* one — an agent that fails in its first second announces it
    // there. A window that dropped it registered the Thread as `starting` a moment later
    // and then never heard another word, so the Deck went on showing a session that had
    // already ended as working, for as long as the window stayed open.
    //
    // Nothing below runs for a held state: there is no Thread yet to withdraw a root move
    // for and none to have a prompt queued against it. `reportHeld` calls back into here
    // once there is.
    if (!get().threads[threadId]) {
      lookFor(threadId);
      set((s) => holdThreadState(s, threadId, state));
      return;
    }
    set((s) => {
      const existing = s.threads[threadId];
      if (!existing) return {};
      // A state the host announces now is one from a session it is still pumping, so a
      // row read back as cut off by a restart was not, and its placeholder state is gone.
      return {
        threads: { ...s.threads, [threadId]: { ...existing, state, interruptedByRestart: undefined } },
      };
    });
    // One of the two observations `runningThreads` is built from, and the one that
    // reaches a Thread nobody is looking at: `thread://state` is a window-wide listener,
    // so a Thread that finishes while the user is on the Terminal surface — which is the
    // ordinary thing to be doing while an agent works — arrives here and nowhere else.
    // Without it the rail went on asserting that a Thread was still working in a
    // directory the window had left, about a session that had ended minutes earlier.
    get().withdrawRootMove();
    // A prompt held for a Thread the user has since switched away from still has to be
    // released. The ThreadPanel's poll follows the selected Thread and only that one,
    // so without this the hold would last until someone came back to look at it —
    // which is the silence this queue exists to end, moved one surface along.
    //
    // Whether the turn is actually over is `refreshThreadInfo`'s to decide off
    // `turn_active`; this only makes sure the question gets asked, and only for a
    // Thread that has something waiting.
    //
    // And asked on every state change regardless: an idle row runs no poll, so this is
    // what keeps `turn_active`, which Pause and Interrupt read, and whether the session
    // is held at all, as current as the state beside them.
    void get().refreshThreadInfo(threadId);
  },

  setActiveThread: (activeThreadId) => {
    set({ activeThreadId });
    // Graph's Open, a node click and the rows' own clicks come here: a row with no
    // answer from the registry asks, since a held session is ended only through it.
    if (activeThreadId && !get().threads[activeThreadId]?.info) {
      void get().refreshThreadInfo(activeThreadId);
    }
  },

  revealThreadPane: (threadId) => {
    const s = get();
    const thread = s.threads[threadId];
    const paneId = thread?.windowPaneId ?? null;
    // All three have to be here. A `windowPaneId` naming a pane that has since been
    // closed is the ordinary end of a session, and the refusal belongs to the caller —
    // which reads the same facts to decide whether to draw the control at all.
    if (!thread || !paneId || !s.panes[paneId]) return false;
    const tab = s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
    if (!tab) return false;
    set((state) => {
      // The focus change first, and the surface move computed against it. `visiblePanes`
      // reads the *active* tab, so asking it before the tab has moved would answer for
      // the tab being left and leave a bell lit on the pane this crossing is putting in
      // front of the reader. One `set` for the whole crossing as well: a surface change
      // and a focus change in two of them draws a frame of the terminal with the wrong
      // pane outlined.
      const tabs = state.tabs.map((t) => (t.id === tab.id ? { ...t, activePaneId: paneId } : t));
      const moved = surfaceMove({ ...state, tabs, activeTabId: tab.id }, "terminal");
      return {
        ...moved,
        tabs,
        activeTabId: tab.id,
        // Looking at the pane is the acknowledgement, exactly as it is in `setActivePane`.
        panes: withoutBell(moved.panes, [paneId]),
        returnPlace: {
          surface: state.surface,
          threadId: state.activeThreadId,
          tabId: state.activeTabId,
          paneId: state.tabs.find((t) => t.id === state.activeTabId)?.activePaneId ?? null,
          // The Thread by name, because that is what the reader is going back to and the
          // titles in this product are the first prompt: "Back to the Thread" would be
          // true of every one of them.
          label: t("store.backTo", { title: thread.title }),
        },
      };
    });
    return true;
  },

  revealPaneThread: (paneId) => {
    const s = get();
    const threadId = s.panes[paneId]?.threadId ?? null;
    // A Thread this window has no record of is not a destination. The pane's link is
    // written from an observation, and `forgetThread` can take the row out from under
    // it — which leaves a pointer at a timeline nothing can draw.
    if (!threadId || !s.threads[threadId]) return false;
    set((state) => ({
      ...surfaceMove(state, "agents"),
      activeThreadId: threadId,
      returnPlace: {
        surface: state.surface,
        threadId: state.activeThreadId,
        tabId: state.activeTabId,
        paneId,
        // The pane by what it is called rather than by its id, which is a UUID nobody
        // has ever seen. `oscTitle` first: it is what the program in the pane calls
        // itself, and it is the name on the tab the user is going back to.
        label: t("store.backTo2", { panes: state.panes[paneId]?.oscTitle || state.panes[paneId]?.title || t("store.thePane") }),
      },
    }));
    return true;
  },

  revealThread: async (threadId, label) => {
    // Read before the load, and it has to be: `openStoredThread` sets `activeThreadId`
    // as a side effect of arriving, so a place captured afterwards would record the
    // destination as the origin and the way back would return you to where you are.
    const from = get();
    const place: ReturnPlace = {
      surface: from.surface,
      threadId: from.activeThreadId,
      tabId: from.activeTabId,
      paneId: from.tabs.find((t) => t.id === from.activeTabId)?.activePaneId ?? null,
      label,
    };

    try {
      await get().openStoredThread(threadId);
    } catch {
      // A Thread the store will not answer for is not a destination, and the surface
      // does not move. Retention prunes events and `forgetThread` removes them
      // outright, so a ledger row naming a Thread that is gone is ordinary rather than
      // exceptional — and arriving at an empty timeline under that Thread's name would
      // be the window claiming to show something it has nothing for.
      return false;
    }
    if (!get().threads[threadId]) return false;

    set((state) => ({
      ...surfaceMove(state, "agents"),
      activeThreadId: threadId,
      returnPlace: place,
    }));
    return true;
  },

  returnFromReveal: () => {
    const place = get().returnPlace;
    if (!place) return;
    set((state) => ({
      ...surfaceMove(state, place.surface),
      // Restored rather than left alone, and only where the subject still exists. A
      // Thread forgotten while its pane was in front of you comes back as no selection,
      // which is what is true; re-selecting a missing id would put the Deck's empty
      // timeline under a header naming a Thread that is gone.
      activeThreadId: place.threadId && state.threads[place.threadId] ? place.threadId : null,
      activeTabId: place.tabId && state.tabs.some((t) => t.id === place.tabId)
        ? place.tabId
        : state.activeTabId,
      tabs:
        place.paneId && place.tabId
          ? state.tabs.map((t) =>
              t.id === place.tabId && t.root && listPanes(t.root).includes(place.paneId!)
                ? { ...t, activePaneId: place.paneId }
                : t,
            )
          : state.tabs,
      // One way back per jump. Leaving it would make the control a toggle between two
      // places, which is a different thing from undoing a crossing and would go on
      // offering itself long after the crossing was forgotten.
      returnPlace: null,
    }));
  },

  loadThreadEvents: async (threadId) => {
    const page = await api.threadEvents(threadId, STORED_THREAD_EVENTS, [...MAY_OMIT]);
    set((s) => {
      const was = s.threads[threadId];
      // Gone, or loaded by somebody else while this read was out: theirs stands.
      if (!was || historyRead(was)) return {};
      return { threads: { ...s.threads, [threadId]: { ...was, ...fromPage(page, was.events) } } };
    });
  },

  openStoredThread: async (threadId, select = true) => {
    // A row with no answer from the registry asks for one: it may have been built before
    // the history read landed, by a link or a search, or that read may have failed, and a
    // session the host holds is ended only through the controls this answer turns on.
    const ask = () => {
      if (!get().threads[threadId]?.info) void get().refreshThreadInfo(threadId);
    };
    const existing = get().threads[threadId];
    if (existing && existing.events.length > 0) {
      if (select) set({ activeThreadId: threadId });
      ask();
      // A failed read leaves the live events on screen and says so; the next open asks again.
      if (!historyRead(existing))
        await get().loadThreadEvents(threadId).catch((error) => {
          // A pane says it itself, with a way to read again.
          if (!select) throw error;
          get().pushNotice(describeError(error));
        });
      return;
    }

    const page = await api.threadEvents(threadId, STORED_THREAD_EVENTS, [...MAY_OMIT]);
    const recorded = page.events;
    // Nothing of it anywhere: a row made here would be a Thread that does not exist (#1029).
    if (!select && !get().threads[threadId] && !recorded.length && !page.unreadable) return;
    // The title comes from the first thing recorded, which is what the Thread was for.
    // The payload type is `Record<string, unknown>`, so every consumer narrows by hand.
    // Cast rather than assert: a stored event from an older version may not have the
    // field, and a missing title is better than a crash reading history.
    const prompt = recorded.find((e) => e.payload.type === "user.prompted");
    const promptText =
      typeof prompt?.payload.text === "string" ? prompt.payload.text : null;
    // 80 characters cut mid-word produced titles like "Repo conventions and traps -
    // Comments explai", which is unreadable in a narrow list and worse in a
    // sentence. Shorter, and cut at a word boundary.
    // What was attached stands before it, counted in characters as Rust counts them (#1001).
    const attached = typeof prompt?.payload.attached === "number" ? prompt.payload.attached : 0;
    const typed = promptText && Array.from(promptText).slice(attached).join("");
    const title = typed ? summarise(typed, 48) : "Thread";
    const started = recorded.find((e) => e.payload.type === "thread.started");

    // Capabilities and permissions are left null on purpose: this Thread is not running,
    // so there is no session to report them, and inventing them would put controls on
    // screen that cannot work.
    // The row as it is now rather than as it was before the read: a registry answer
    // written while the events were on their way, a `null` after a stop included, is
    // newer than anything captured before the await.
    set((s) => {
      const now = s.threads[threadId];
      // What was heard while the read was out goes after it, as `loadThreadEvents` puts it (#425):
      // on the row, or in the bucket where there was no row to hear it.
      const heard = withHeldFirst(s.heldThreadEvents[threadId] ?? null, now?.events ?? []);
      const held = fromPage(page, heard);
      return {
        ...(select ? { activeThreadId: threadId } : {}),
        threads: {
          ...s.threads,
          [threadId]: {
            // What the disk read does not carry (role, storedOnly, hasPlan, …) stays as the row has it (#393).
            ...now,
            id: threadId,
            profileId: now?.profileId ?? "",
            runtimeId: started?.agent.runtime_id ?? now?.runtimeId ?? "",
            title: now?.title ?? title,
            // The read always has the newest events, so its last state is the Thread's (#357).
            // Not on a row a restart cut off: only the registry's answer takes that back (#413).
            // And a record with no state in it says nothing about the row's (#426).
            state: (now?.interruptedByRestart ? null : lastThreadState(held.events)) ?? now?.state ?? "completed",
            ...held,
            capabilities: now?.capabilities ?? null,
            permissions: now?.permissions ?? null,
            info: now?.info ?? null,
            // Recorded on the thread.started event, so a session reached from prompt
            // history long after it ended is still known to be a pane session — and
            // still does not get a composer.
            paneId:
              now?.paneId ??
              (started?.links.find((l) => "pane_id" in l) as { pane_id?: string } | undefined)
                ?.pane_id ??
              null,
          },
        },
      };
    });
    ask();
  },

  refreshThreadInfo: async (threadId) => {
    // Read before the call and checked after it. A reading issued before a release and
    // answered after one describes a turn that has since started, and acting on its
    // `turn_active: false` would hand the runtime the second prompt this queue exists
    // to keep out of it.
    const generation = releaseGeneration.get(threadId) ?? 0;
    const asked = (infoAsked.get(threadId) ?? 0) + 1;
    infoAsked.set(threadId, asked);
    let info: api.ThreadInfo | null;
    try {
      info = await api.threadInfo(threadId);
    } catch {
      // The Thread may have ended between render and fetch.
      return;
    }
    // An answer older than one already written describes an earlier moment: a positive
    // reply landing after a stop's `null` would put End Thread and Kill back on a session
    // that is gone. Only a newer one is dropped, so a slow reply still lands.
    if (asked < (infoApplied.get(threadId) ?? 0)) return;
    infoApplied.set(threadId, asked);
    set((s) => {
      const existing = s.threads[threadId];
      if (!existing) return {};
      // A `null` is the registry answering that it holds no such session — an answer,
      // not a failure to ask, which is what the `catch` above covers. Keeping the last
      // `info` would leave the composer reading `turn_active` and `accepts_input` off a
      // session that has ended: Send stays disabled and the runtime's turn-limit
      // sentence stays on screen for a Thread that is gone. Dropped rather than
      // rewritten, because nothing here knows what those fields became.
      if (!info) {
        // A read-back row's placement came from the session that is gone, and its worktree may
        // be gone with it (#427).
        const placement = existing.storedOnly ? undefined : existing.placement;
        return { threads: { ...s.threads, [threadId]: { ...existing, info: null, placement } } };
      }
      // A row read back as cut off by a restart whose session the registry holds was not
      // cut off: a reload of the webview alone. Its stored state is the one this host last
      // wrote, and stands where nothing newer has replaced the placeholder.
      const cut = existing.interruptedByRestart;
      return {
        threads: {
          ...s.threads,
          [threadId]: {
            ...existing,
            ...(cut
              ? {
                  interruptedByRestart: undefined,
                  state: existing.state === "idle" ? (cut.wasDoing as api.ThreadState) : existing.state,
                }
              : {}),
            // A row read back from disk carries no profile; the session names its own.
            profileId: existing.profileId || info.profile_id,
            placement: existing.placement ?? info.placement,
            info,
            capabilities: info.capabilities,
            permissions: info.permissions,
          },
        },
      };
    });

    // This read is the store's only news about whether a session is still alive — the
    // `null` above included, which is what End Thread produces — so it is where a rail
    // line claiming one is still working has to be taken back.
    get().withdrawRootMove();

    const held = get().queuedPrompts[threadId] ?? [];
    if (held.length === 0) return;

    // One that did not go holds back what is behind it until the person says what to do.
    if (held[0]!.unsent) return;

    // There is no session left to release into. Kept and marked rather than dropped: Tervin
    // took responsibility for this text when it held it, and it is nowhere else.
    if (!info) {
      set((s) => ({
        queuedPrompts: {
          ...s.queuedPrompts,
          [threadId]: (s.queuedPrompts[threadId] ?? []).map((p) => ({ ...p, unsent: t("thread.held.ended") })),
        },
      }));
      get().pushNotice(
        held.length === 1
          ? t("store.theSessionEndedBeforeA", { summarise: summarise(held[0]!.text, 60) })
          : t("store.theSessionEndedBeforeHeld", { n: held.length }),
      );
      return;
    }

    if (info.turn_active) return;
    // A release already on its way out owns this Thread's turn, even though the flag
    // it sets has not been read back yet.
    if (releasing.has(threadId)) return;
    if ((releaseGeneration.get(threadId) ?? 0) !== generation) return;

    // One prompt per release, in order. Taken out of the queue before the send is
    // awaited rather than after, so a poll landing in the meantime cannot find it and
    // send it a second time.
    const next = held[0]!;
    releaseGeneration.set(threadId, generation + 1);
    releasing.add(threadId);
    set((s) => ({
      queuedPrompts: {
        ...s.queuedPrompts,
        [threadId]: (s.queuedPrompts[threadId] ?? []).filter((p) => p.id !== next.id),
      },
    }));
    try {
      // Same notices as a prompt typed at an idle Thread, for the same reason: an
      // attachment outside the Thread's worktree still points where it was.
      for (const notice of await api.threadSend(threadId, next.text, next.attachments)) {
        get().pushNotice(notice);
      }
    } catch (e) {
      // Back at the front with the reason on it, which is what keeps the next poll from trying
      // it again and tells it from one that never left.
      const unsent = describeError(e);
      set((s) =>
        s.threads[threadId]
          ? {
              queuedPrompts: {
                ...s.queuedPrompts,
                [threadId]: [{ ...next, unsent }, ...(s.queuedPrompts[threadId] ?? [])],
              },
            }
          : {},
      );
      get().pushNotice(t("store.sendingAHeldPromptFailed", { unsent, summarise: summarise(next.text, 60) }));
    } finally {
      releasing.delete(threadId);
    }
  },

  queuePrompt: (threadId, text, attachments) =>
    set((s) => {
      if (!s.threads[threadId]) return {};
      return {
        queuedPrompts: {
          ...s.queuedPrompts,
          [threadId]: [
            ...(s.queuedPrompts[threadId] ?? []),
            { id: crypto.randomUUID(), text, attachments },
          ],
        },
      };
    }),

  retryQueuedPrompts: async (threadId) => {
    set((s) => ({
      queuedPrompts: {
        ...s.queuedPrompts,
        [threadId]: (s.queuedPrompts[threadId] ?? []).map((p) => ({ ...p, unsent: undefined })),
      },
    }));
    await get().refreshThreadInfo(threadId);
  },

  cancelQueuedPrompt: (threadId, id) =>
    set((s) => {
      const held = s.queuedPrompts[threadId];
      if (!held) return {};
      const rest = held.filter((p) => p.id !== id);
      // A prompt already released is gone from this list and on its way to the runtime.
      // Nothing to do rather than a second answer about it.
      if (rest.length === held.length) return {};
      return { queuedPrompts: { ...s.queuedPrompts, [threadId]: rest } };
    }),

  setHandoffWindow: (handoffWindow) => set({ handoffWindow }),

  setComposerDraft: (threadId, text) =>
    set((s) => ({
      composerDrafts: { ...s.composerDrafts, [threadId ?? NEW_THREAD_DRAFT]: text },
      // An emptied box holds no briefing, so the record of one expires with it. Only on
      // the slot a briefing lands in — `prepareHandoff` deselects, so that is the new
      // Thread's — and only on empty: every other edit is the reason a handoff goes to a
      // composer at all, and `preparedHandoff` is what makes those edits *visible*
      // rather than silent.
      preparedHandoff:
        threadId === null && text.trim() === "" ? null : s.preparedHandoff,
    })),

  // --------------------------------------------------------------- notices

  stageAttachment: (attachment, paneThread) =>
    set((s) =>
      paneThread === undefined
        ? { stagedAttachments: [...s.stagedAttachments, attachment] }
        : { paneAttachments: { ...s.paneAttachments, [paneThread]: [...(s.paneAttachments[paneThread] ?? []), attachment] } },
    ),

  unstage: (sent) =>
    set((s) => {
      const kept = (staged: Record<string, unknown>[]) => staged.filter((one) => !sent.includes(one));
      return {
        stagedAttachments: kept(s.stagedAttachments),
        paneAttachments: Object.fromEntries(Object.entries(s.paneAttachments).map(([id, staged]) => [id, kept(staged)])),
      };
    }),

  removeAttachment: (index) =>
    set((s) => ({ stagedAttachments: s.stagedAttachments.filter((_, at) => at !== index) })),

  clearAttachments: () => set({ stagedAttachments: [] }),

  refreshConnections: async () => {
    try {
      set({ connections: await api.connections() });
    } catch (e) {
      get().pushNotice(describeError(e));
    }
  },

  openConnection: async (kind, title) => {
    let spec: api.LaunchSpec;
    try {
      spec = await api.connectionLaunchSpec(kind);
    } catch (e) {
      get().pushNotice(describeError(e));
      return;
    }
    // An ssh session reaches beyond this machine, and the local kinds do not. Read off
    // the kind here and nowhere else.
    get().addPane(
      connectionPane(
        spec,
        title,
        kind.kind === "ssh" || kind.kind === "mosh",
        get().environment?.project_root ?? ".",
      ),
    );
  },

  launchConnectionProfile: (entry) => {
    get().addPane(
      connectionPane(
        entry.spec,
        entry.profile.label,
        entry.remote,
        get().environment?.project_root ?? ".",
      ),
    );
  },

  reachingShells: [],

  reconnectShell: async (alias, session, grid) => {
    if (get().reachingShells.includes(session)) return;
    const keptIn = () =>
      Object.values(get().panes).filter((pane) => pane.tmuxCc?.kept === session);
    const drawn = keptIn().find((pane) => !pane.supervisorLost);
    if (drawn) {
      const tab = get().tabs.find((one) => one.root && listPanes(one.root).includes(drawn.id));
      if (tab) set({ activeTabId: tab.id });
      return;
    }
    set((s) => ({ reachingShells: [...s.reachingShells, session] }));
    try {
      const back = await api.remoteShellReconnect(session, grid.cols, grid.rows);
      const lost = keptIn();
      if (back.attached) {
        get().attachTmuxAsTabs(back.attached, alias, true);
        // After the new ones, so the tab that is shown is theirs.
        for (const pane of lost) get().removePane(pane.id);
      } else {
        for (const pane of lost) get().markPaneSupervisorLost(pane.id, back.report);
      }
      if (back.heard !== "live") get().pushNotice(back.report);
    } catch (e) {
      get().pushNotice(describeError(e));
    } finally {
      set((s) => ({ reachingShells: s.reachingShells.filter((one) => one !== session) }));
    }
  },

  attachTmuxAsTabs: (attached, alias, kept) => {
    const byWindow = new Map<string, api.TmuxCcPane[]>();
    for (const pane of attached.panes) {
      byWindow.set(pane.window, [...(byWindow.get(pane.window) ?? []), pane]);
    }

    const panes: Record<string, Pane> = {};
    const tabs: Tab[] = [];
    let activeTabId: string | null = null;

    for (const window of attached.windows) {
      // Reading order: top to bottom, left to right. A session kept in step with tmux has the
      // exact nesting and is drawn by `tmuxtabs.ts`; this is a Task's run or a kept shell, which
      // is one pane unless somebody split it there.
      const members = [...(byWindow.get(window.id) ?? [])].sort(
        (a, b) => a.top - b.top || a.left - b.left,
      );
      if (members.length === 0) continue;

      let root = leaf(members[0]!.paneId);
      for (let i = 1; i < members.length; i++) {
        // Two panes on the same row sit side by side; a pane on a new row stacks
        // below its predecessor. Structure, not geometry.
        const direction: SplitDirection =
          members[i]!.top === members[i - 1]!.top ? "row" : "column";
        root = splitPane(root, members[i - 1]!.paneId, direction, members[i]!.paneId);
      }

      for (const member of members) {
        panes[member.paneId] = tmuxPane(attached, window.name, member, alias, kept);
      }

      const active = members.find((m) => m.active) ?? members[0]!;
      const tab: Tab = {
        id: nextTabId(),
        title: window.name || attached.session,
        titlePinned: false,
        root,
        activePaneId: active.paneId,
        zoomedPaneId: null,
        tmuxCc: { connectionId: attached.connectionId, window: window.id },
      };
      tabs.push(tab);
      if (window.active) activeTabId = tab.id;
    }

    if (tabs.length === 0) {
      get().pushNotice(
        t("store.hasNoWindowsToAttach", { session: attached.session }),
      );
      return;
    }

    set((s) => ({
      tabs: [...s.tabs, ...tabs],
      panes: { ...s.panes, ...panes },
      activeTabId: activeTabId ?? tabs[0]!.id,
      tmuxConnections: {
        ...s.tmuxConnections,
        [attached.connectionId]: { session: attached.session },
      },
    }));
    const ended = endedUnheld.get(attached.connectionId);
    if (ended) {
      endedUnheld.delete(attached.connectionId);
      get().handleTmuxCcEvent({ ...ended, paneIds: attached.panes.map((p) => p.paneId) });
    }
  },

  handleTmuxCcEvent: (event) => {
    const session = get().tmuxConnections[event.connectionId]?.session ?? t("store.aTmuxSession");
    switch (event.kind) {
      case "arranged":
        // `routeToTmux`'s, below: it never reaches here.
        break;
      case "windowRenamed":
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.tmuxCc?.connectionId === event.connectionId &&
            t.tmuxCc.window === event.window &&
            // A name the user typed outranks the program's, the same rule OSC
            // titles follow.
            !t.titlePinned
              ? { ...t, title: event.name }
              : t,
          ),
        }));
        break;
      case "windowClose": {
        // An observation, not an inference: tmux watched the window's panes end and
        // said so, which is what makes closing the tab honest.
        // Its panes and not the tab: a shell of this Mac's can have been split in beside them.
        for (const paneId of event.paneIds) if (get().panes[paneId]) get().removePane(paneId);
        break;
      }
      case "windowAdd":
        // A stated limit rather than a silent one: these tabs are built at attach.
        get().pushNotice(
          t("store.tmuxAddedAWindowTo", { session }),
        );
        break;
      case "notTyped":
        // Every window hears this, and one of them draws the pane.
        if (get().panes[event.paneId]) {
          get().pushNotice(t("tmux.notTyped", { session, reason: event.reason }));
        }
        break;
      case "ended": {
        // Every window hears this. One that holds no such connection drew none of it, or is still
        // being handed it, so it keeps the event for `attachTmuxAsTabs` and says nothing.
        if (!(event.connectionId in get().tmuxConnections)) {
          endedUnheld.set(event.connectionId, event);
          break;
        }
        // Control mode ended; nothing about the processes was observed. Each pane
        // gets the supervisor-lost claim — the one that gates writes without
        // claiming an exit — and the strip on it says where to attach again.
        const reason =
          t("store.tmuxControlModeEnded") + (event.reason ? ` (${event.reason})` : "") + ".";
        const host = event.paneIds
          .map((id) => get().panes[id])
          .find((pane) => pane?.remote)?.sshProfile;
        for (const paneId of event.paneIds) {
          get().markPaneSupervisorLost(paneId, host ? hostLost(host, event) : reason);
        }
        set((s) => {
          const { [event.connectionId]: _gone, ...rest } = s.tmuxConnections;
          return { tmuxConnections: rest };
        });
        // Nothing here was drawing it: a pane closed by hand, or an attach that failed and said so.
        if (event.paneIds.length === 0) break;
        if (host) {
          get().pushNotice(hostLost(host, event));
          break;
        }
        get().pushNotice(
          t("store.controlModeToEnded", { session, ended: t("tmux.ended") }),
        );
        break;
      }
    }
  },

  pushNotice: (message) =>
    set((s) => (s.notices.includes(message) ? {} : { notices: [...s.notices, message] })),

  noteTriggerFired: (triggerId, at) =>
    set((s) => ({ triggerFires: { ...s.triggerFires, [triggerId]: at } })),

  noteLogLine: (line) =>
    set((s) => ({
      logLines: appendLogLine(s.logLines, line),
      logAppended: s.logAppended + 1,
      // Counted only while the reader is somewhere else. An error that arrives with
      // Diagnostics already on screen has been shown, and a problem row about something
      // you are looking at is the interface telling you about something you can see.
      unseenLogErrors:
        line.severity === "error" && s.surface !== "diagnostics"
          ? s.unseenLogErrors + 1
          : s.unseenLogErrors,
    })),

  clearNotice: (message) =>
    set((s) =>
      s.notices.includes(message)
        ? { notices: s.notices.filter((n) => n !== message) }
        : {},
    ),

  replaceNotice: (previous, next, blockId) =>
    set((s) => {
      const at = previous === null ? -1 : s.notices.indexOf(previous);
      const notices = [...s.notices];
      if (at !== -1) notices[at] = next;
      else if (!notices.includes(next)) notices.push(next);
      // Only the sentences still drawn keep their Block, so the map is as short as the rail.
      const noticeBlocks = Object.fromEntries(
        Object.entries(s.noticeBlocks).filter(([text]) => text !== next && notices.includes(text)),
      );
      if (blockId) noticeBlocks[next] = blockId;
      return { notices, noticeBlocks };
    }),

  dismissNotice: (index) =>
    set((s) => {
      const dismissed = s.notices[index];
      return {
        notices: s.notices.filter((_, i) => i !== index),
        // Remembered by its text, because that is what the backend list is keyed by:
        // `AppState::notice` refuses a string it already holds, so the sentence is the
        // identity on both sides and nothing else is available to match on.
        dismissedNotices:
          dismissed === undefined || s.dismissedNotices.includes(dismissed)
            ? s.dismissedNotices
            : [...s.dismissedNotices, dismissed],
      };
    }),
})));

routeToTmux(useWorkspace);
recordLayout(useWorkspace);

/**
 * The pane with focus, or null when the window has no tab or the tab has no pane.
 *
 * One derivation of "which pane is being looked at", because there is one answer and
 * everything that reads it has to read the same one.
 */
function focusedPane(s: WorkspaceState): Pane | null {
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  if (!tab?.activePaneId) return null;
  return s.panes[tab.activePaneId] ?? null;
}

/**
 * Start a follow whenever the focused pane, or its directory, changes.
 *
 * This is the only thing that starts one, and that is the fix rather than an
 * implementation detail. It was two explicit calls — one at the end of `setActivePane`,
 * one at the end of `setPaneCwd` — and that list was already wrong on the day it was
 * written. `setActiveTab` changes `activeTabId`, `focusAdjacentPane` is `mod+]` and
 * `mod+[` and both are default bindings, and `removePane` and `closeTab` reassign
 * `activePaneId` to whatever survived: four ordinary ways to change which pane is being
 * looked at, none of them a click, none of them on the list. A keyboard user switching
 * tabs therefore left the project root, the identity tag, the file explorer, the Blocks
 * list and the `confined_to_project` boundary all describing the repository of the pane
 * just left — spec 36's incident reached by a keystroke, and with nothing on screen
 * saying the two disagreed until the next prompt in the newly focused pane happened to
 * report its directory.
 *
 * So the trigger is the derived fact itself — the focused pane's directory — rather
 * than an enumeration of the setters that can move it. A mutator added later cannot
 * forget to join a list it is not on, which is the only version of this that stays true.
 * `setPaneCwd` is covered by the same subscription and for the same reason: a `cd` in
 * the focused pane changes that pane's directory, and a `cd` in any other pane does not
 * change this value at all — which is the background-pane refusal falling out of the
 * derivation rather than being asked for.
 *
 * The pane id is compared as well as the directory, because moving focus between two
 * panes that happen to sit in the same directory is not a question worth asking twice —
 * and `followFocusedPane` would decline it anyway, against `followedCwd`.
 */
function followFocusChanges(
  s: WorkspaceState & WorkspaceActions,
  previous: WorkspaceState,
): void {
  const now = focusedPane(s);
  if (!now) return;
  const before = focusedPane(previous);
  if (before && before.id === now.id && before.cwd === now.cwd) return;
  void s.followFocusedPane(now.id);
}

useWorkspace.subscribe(followFocusChanges);

// A pane with a palette of its own started, moved here or went.
useWorkspace.subscribe((s, before) => {
  if (s.panes === before.panes) return;
  if (JSON.stringify(panesSeeDark(s)) !== JSON.stringify(reported?.own ?? {})) reportColorScheme();
});

/** The backend id of the pane the keyboard is in, for the host: null while no pane has it. */
export function paneLookedAt(s: WorkspaceState): string | null {
  return s.surface === "terminal" ? (focusedPane(s)?.backendId ?? null) : null;
}

/** One record and the Ghostty config, as they are drawn together. */
function withGhostty(own: Appearance, ghostty: GhosttyState): Pick<WorkspaceState, "appearance" | "ghostty"> {
  const dark = terminalIsDark(own, useWorkspace.getState().systemAppearance);
  return drawnWith(own, ghostty, DEFAULT_APPEARANCE, dark);
}

const ghosttyHost: GhosttyHost = {
  get: () => useWorkspace.getState(),
  set: (own, ghostty) => {
    useWorkspace.setState(withGhostty(own, ghostty));
    // A Ghostty theme brings a background, which can be light where the one before was dark.
    reportSchemeIfMoved();
  },
  defaults: DEFAULT_APPEARANCE,
  stored: async () => JSON.parse((await api.settingsGet(APPEARANCE_KEY)) ?? "{}") as Record<string, unknown>,
  change: (set, drop_if) => changeRow(APPEARANCE_KEY, { fields: { set, drop_if } }),
};

/** The rows a window reads again after another one changed them. What is open or how wide is its own. */
const FOLLOWED = [
  APPEARANCE_KEY,
  DISCLOSURE_KEY,
  KEYBINDINGS_KEY,
  CUSTOM_KEYBINDINGS_KEY,
  CUSTOM_THEMES_KEY,
  CLIPBOARD_HOSTS_KEY,
  CLIPBOARD_READ_HOSTS_KEY,
  SETTINGS_HISTORY_KEY,
];

/** Another window changed this row, and recorded that it did (#1022). */
export async function rereadSetting(key: string, emptiesPasteHistory = false): Promise<void> {
  if (emptiesPasteHistory) clearPasteHistory();
  if (!FOLLOWED.includes(key)) return;
  rowMoved(key);
  await useWorkspace.getState().loadAppearance({ only: key, records: false });
}

/**
 * Add what a change moved to the settings history (#926).
 *
 * On the store rather than in each setter, so a control, a chord, the palette and a saved
 * `settings.toml` are all recorded by the one path, and a setter added later cannot forget. What
 * another window changed is not: that one records it.
 */
function recordSettingChanges(s: WorkspaceState, previous: WorkspaceState): void {
  if (
    !recording ||
    s.settingsHistory === null ||
    previous.settingsHistory === null ||
    (s.appearance === previous.appearance &&
      s.disclosure === previous.disclosure &&
      s.keybindings === previous.keybindings)
  )
    return;
  const settingsHistory = withChanges(s.settingsHistory, previous, s, Date.now(), pressUnderWay());
  if (settingsHistory === s.settingsHistory) return;
  useWorkspace.setState({ settingsHistory });
  // Best-effort like the settings themselves: the change is in force either way.
  const change = listChange(null, s.settingsHistory, settingsHistory, true);
  void changeRow(SETTINGS_HISTORY_KEY, change).catch(() => {});
}

useWorkspace.subscribe(recordSettingChanges);

/** Render an IPC error as one readable sentence. */
/**
 * The last state a stored Thread reached.
 *
 * Read from the event stream rather than assumed, because a Thread that was interrupted
 * or disconnected must not be shown as completed — the whole point of an append-only
 * record is that it says what actually happened.
 */
function lastThreadState(events: api.TervinEvent[]): api.ThreadState | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const payload = events[i]!.payload;
    if (payload.type === "thread.state") {
      return typeof payload.state === "string" ? (payload.state as api.ThreadState) : null;
    }
    if (payload.type === "thread.completed") return "completed";
    if (payload.type === "thread.failed") return "failed";
  }
  return null;
}

/**
 * What the notice rail says about a project's `.tervin/`, or null for nothing to say.
 *
 * This is the whole of what opening a project does about a committed directory of
 * somebody else's commands: one notice saying it is there, what it holds, and what of it
 * does not wait for an answer. Not a dialog — a repository you cloned should not
 * be able to interrupt you on open, and it certainly should not be able to run.
 *
 * Null once the question has been answered, because a sentence that stays up after its
 * question is settled is one people learn to skip, and the next one then loses its
 * audience too.
 */
function workspaceDirNotice(dir: api.WorkspaceDirectory): string | null {
  const found = dir.entries.length + dir.problems.length;
  if (!dir.present || found === 0 || dir.consent.state === "given") return null;
  // Counted rather than described: "6 commands" is something a person can make a
  // decision about, and "some workflows" is not.
  const files = t("store.files", { n: found });
  const commands = t("store.commands", { n: dir.command_count });
  const read = t("store.openProjectDirectoryInThe");
  // A `triggers.toml` is the one member that is already doing something. It is compiled
  // at project open and matches from then on, because marking a line, saying so and
  // noting a match on a Block run nothing and send nothing — so "nothing in it is
  // enabled" without this clause would be the comfortable claim and the false one.
  const patterns = dir.entries.reduce((n, e) => n + e.triggers.length, 0);
  const matching =
    patterns === 0
      ? ""
      : t("store.itsTriggersAreAlreadyMatching", { n: patterns });
  // `policy.yaml` is outside the answer too: a rule that denies or asks only holds more
  // back, so it waits for nobody. The listing reads the file and not what was put in force,
  // which can fail, so Settings is named for that. A rule that allows waits for its own
  // approval there and is not counted here.
  const restricting = dir.policy ? dir.policy.rules - dir.policy.allows : 0;
  const rules =
    restricting === 1
      ? t("store.itsPolicyYamlHas1")
      : t("store.itsPolicyYamlHasRules", { restricting });
  if (dir.consent.state === "stale") {
    const off =
      restricting > 0
        ? t("store.theRestOfTheDirectory", { rules })
        : t("store.nothingFromItIsEnabled");
    return t("store.hasACommittedTervinDirectory", { projectRoot: dir.project_root, files, commands, off, matching, read });
  }
  const off =
    restricting > 0
      ? t("store.theRestOfTheDirectory2", { rules })
      : t("store.nothingInItIsEnabled");
  return t("store.hasACommittedTervinDirectory2", { projectRoot: dir.project_root, files, commands, off, matching, read });
}

/**
 * The Threads the window has evidence are still holding a live process.
 *
 * Two observations, and both are required, because each answers half of it and each
 * arrives by a route the other cannot reach.
 *
 * `info.running` is the registry's own word — `session.is_running()` — and it is the
 * field beside the `metadata.cwd` the sentence below names, so one object read once
 * cannot name a directory belonging to a session the same read says is gone. What it
 * is not is current: `info` is written only from a `thread_info` answer, and the
 * only poll of it lives in `ThreadPanel`, following the *selected* Thread while the
 * Agents surface is mounted. Start a second Thread and the first becomes a background
 * Thread nothing asks about again; start one from a trigger and it is never selected at
 * all. Its `running: true` then stands frozen for the rest of the session, which is how
 * this line came to be raised about Threads that had finished and could not be
 * withdrawn about the one it named.
 *
 * `deckGroup(t.state)` is the half that stays current. `thread://state` is a window-wide
 * listener, so every Thread's state is updated whatever surface is on screen and
 * whichever Thread is selected — and it is the same partition the Deck's headings and
 * the top bar's count read, so a rail line about a working Thread and a Deck showing
 * none cannot both be on screen.
 *
 * Requiring both is what makes each ending observable. A Thread that finishes in the
 * background leaves the working group; a Thread that is ended leaves the registry, and
 * `refreshThreadInfo` writes `info: null` for it. Neither alone catches the other.
 *
 * What is still not caught, said rather than left to be found: a session that dies
 * without its runtime announcing a state and without anything reading the registry
 * again stays in this set. The line then rests on the last thing the window actually
 * observed, which is the honest position to be wrong from — but it is a claim that can
 * outlive its subject, and nothing here can tell that it has.
 *
 * The limit, said rather than left to be found. A session that holds no process between
 * turns — Codex's resting state — is not counted, so a root that moves while one is idle
 * puts nothing on the rail. That case has a better guard than a notice: the composer
 * states the directory the next turn will write in *before* Send, where it can still be
 * read and changed. The rail line is for the turn already in flight, which nobody gets
 * to check.
 */
function runningThreads(state: WorkspaceState): ThreadView[] {
  return Object.values(state.threads).filter(
    (t) => t.info?.running === true && deckGroup(t.state) === "working",
  );
}

/**
 * What the rail says about a root that moved under a running Thread, or null for nothing
 * to say.
 *
 * Two absolute directories in one line, because the point is the split between them: the
 * running Thread goes on writing where it started, and the root that just moved decides
 * where the *next* one starts. Naming only the new root — which is all this said when it
 * lived in `followFocusedPane` — leaves the reader to work out that their agent is not in
 * it, which is the same guess the spec's incident was made of.
 *
 * The directory comes from the runtime's own answer, which is the field the Thread header
 * reads and for the same reason: Tervin asked for a directory and the runtime reports the
 * one every path it writes is relative to. Named only when every running Thread reports
 * the same one — three directories in a rail line is a line nobody finishes, and naming
 * the first of three is a claim about the other two that nothing here has.
 */
function rootMovedNotice(root: string, running: ThreadView[]): string | null {
  if (running.length === 0) return null;
  const first = running[0]?.info?.metadata?.cwd ?? null;
  const where = first && running.every((t) => t.info?.metadata?.cwd === first) ? first : null;
  const kept = where
    ? t("store.keptIn", { n: running.length, where })
    : t("store.keptStartedIn", { n: running.length });
  return t("store.theProjectRootIsNow", { root, kept });
}

/**
 * The code-map fields for a store whose root is about to be `root` (spec 053 FR-016): the
 * maps dropped and the generation raised when the root moves, nothing otherwise. A map of
 * the last project under this one's name is a false picture, and a press still in flight
 * for it is answered into a generation nobody is drawing any more.
 */
function codeMapsAt(s: WorkspaceState, root: string): Partial<WorkspaceState> {
  return s.environment?.project_root === root
    ? {}
    : { codeMaps: {}, codeMapShown: null, codeMapGeneration: s.codeMapGeneration + 1 };
}

export function describeError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

/**
 * The `CommandError` code a rejected `invoke` carries, when it carries one.
 *
 * Null rather than a placeholder for everything else — a thrown `TypeError` from the
 * bridge itself has no code, and a caller that branches on one must not be handed a
 * string that looks like a backend answer.
 */
export function errorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

/**
 * Threads that have proposed a plan and are waiting on a decision.
 *
 * A plan is the one moment where changing what an agent is about to do is still
 * free, and it is worthless if nobody notices it happened. The Plan surface had no
 * badge, so an agent could finish planning, stop, and wait indefinitely while the
 * only sign was a tab that looked exactly like it had all session.
 */
function threadsAwaitingPlan(state: WorkspaceState): ThreadView[] {
  return Object.values(state.threads).filter((t) => {
    if (t.state !== "waiting_for_permission") return false;
    return t.events.some((e) => e.payload.type === "plan.proposed");
  });
}

/**
 * Commands still running in the named panes, oldest first.
 *
 * Oldest first because that is the one worth naming when a tab has several: it is the
 * one that has been going long enough to have been forgotten.
 */
export function runningInPanes(
  state: WorkspaceState,
  paneIds: string[],
): RunningBlock[] {
  return Object.values(state.runningBlocks)
    .filter((r) => paneIds.includes(r.paneId))
    .sort((a, b) => a.startedAt - b.startedAt);
}

/**
 * Background work still going, newest first.
 *
 * The rail's task slot reads this and draws nothing when it is empty, so background
 * work that has finished leaves the rail rather than sitting there as a record. The
 * Deck keeps the finished ones — a failed index walk is the row worth reading when
 * path completion has gone quiet — which is why this narrows and the Deck does not.
 */
export function runningTasks(state: WorkspaceState): api.BackgroundTask[] {
  return state.tasks.filter((t) => t.state === "running");
}

/**
 * Threads blocked on the user, out of a list somebody already has.
 *
 * The predicate rather than the lookup, because the two callers hold different things: the
 * shell has the whole state and the Agents surface has an array it has already taken out of
 * it. Two copies of `deckGroup(t.state) === "waiting"` would be two claims about the one
 * number in this product with a clock on it, and the surface's heading, the rail's badge,
 * the top bar's chip and its live region are all drawn from it at once.
 */
export function waitingOnYou(threads: readonly ThreadView[]): ThreadView[] {
  return threads.filter((t) => deckGroup(t.state) === "waiting");
}

/**
 * Threads blocked on the user, which the top bar's bell and its live region surface.
 *
 * Same derivation as the Agents surface's waiting rows, so the chip's count and the
 * surface's count are the same number rather than two numbers that agree today.
 */
export function threadsNeedingUser(state: WorkspaceState): ThreadView[] {
  return waitingOnYou(Object.values(state.threads));
}

/**
 * Whether a command in this pane waits on a password where it cannot be seen (#976). A pane
 * on screen has its own strip saying so, and the person may be typing it.
 */
export function passwordWaits(state: WorkspaceState, paneId: string): boolean {
  return Boolean(state.panes[paneId]?.secureInput) && !visiblePanes(state).includes(paneId);
}

/**
 * A pane asking for someone: a bell or a program's notification not yet seen, a Thread
 * in that pane waiting on you, a password asked for out of sight, or a program in it reporting that it is blocked on input
 * (OSC 7501). The last is the program's claim and a state rather than an event, so no
 * visit clears it: it goes when the program says otherwise or stops being there to say it.
 *
 * One derivation, so the ring a pane draws and the pane `pane.focus.waiting` goes to
 * cannot disagree about which panes those are.
 */
export function paneWantsYou(state: WorkspaceState, paneId: string): boolean {
  if (state.panes[paneId]?.bell) return true;
  if (passwordWaits(state, paneId)) return true;
  if (state.panes[paneId]?.programStatus?.state === "blocked") return true;
  return threadsNeedingUser(state).some((t) => drawsThread(state, paneId, t));
}

/** Whether this Thread runs in that pane, or that pane shows its conversation (#1029). */
export const drawsThread = (state: WorkspaceState, paneId: string, thread: ThreadView): boolean =>
  thread.windowPaneId === paneId || conversationOf(state.panes[paneId]?.content) === thread.id;

/** Where a waiting Thread is answered in this window: its own pane, else one that shows its conversation. */
const paneToAnswer = (state: WorkspaceState, thread: ThreadView): string | null =>
  (thread.windowPaneId && state.panes[thread.windowPaneId]
    ? undefined
    : Object.values(state.panes).find((pane) => conversationOf(pane.content) === thread.id)?.id) ??
  thread.windowPaneId ??
  null;

/**
 * What a zoom on this pane hides: how many other panes, and how many of those want you.
 *
 * Null for a pane that is not zoomed, and for a zoom that hides nothing (a tab of one
 * pane), which has nothing to say. One derivation for the header's badge, the pane's
 * spoken name and the tab's word, so the three cannot disagree about a count.
 */
export function zoomHides(
  state: WorkspaceState,
  paneId: string,
): { hidden: number; waiting: number } | null {
  const tab = state.tabs.find((t) => t.zoomedPaneId === paneId);
  const hidden = tab?.root ? listPanes(tab.root).filter((id) => id !== paneId) : [];
  if (hidden.length === 0) return null;
  return { hidden: hidden.length, waiting: hidden.filter((id) => paneWantsYou(state, id)).length };
}

/**
 * The next pane wanting you after the focused one, across every tab in strip order and
 * each tab's panes in tree order, wrapping. Null when no other pane wants you.
 */
export function nextPaneWantingYou(state: WorkspaceState): string | null {
  const order = state.tabs.flatMap((t) => (t.root ? listPanes(t.root) : []));
  const current = state.tabs.find((t) => t.id === state.activeTabId)?.activePaneId ?? null;
  const start = current ? order.indexOf(current) : -1;
  for (let step = 1; step <= order.length; step++) {
    const id = order[(start + step) % order.length]!;
    if (id !== current && paneWantsYou(state, id)) return id;
  }
  return null;
}

/**
 * Has discovery *observed* this runtime present?
 *
 * Three states, and the middle one is why this is not a flag on a profile:
 *
 * - **Discovery has not answered** — `agentsDiscovery` is null, and it stays null if the
 *   probe never runs. Nothing is known, so this returns true: withholding here would
 *   report a missing binary nobody has looked for.
 * - **Discovery answered and named it available.** True.
 * - **Discovery answered and did not name it.** False — an observation rather than an
 *   absence of evidence, and the only case that changes anything.
 *
 * That is `tervin_core::binaries::Located`'s distinction between `Unproven` and
 * `NotInstalled`, one layer up. The caller is `refreshAgents`, which drops a *defaulted*
 * profile naming a runtime this returns false for.
 */
export function runtimeIsInstalled(
  discovery: api.AgentsDiscovery | null,
  runtimeId: string,
): boolean {
  if (!discovery) return true;
  return discovery.discovered.some((d) => d.runtime_id === runtimeId && d.available);
}

/**
 * Decisions waiting for an answer, oldest first.
 *
 * **A different number from {@link threadsNeedingUser}, and both are needed.** That one
 * counts *agents* in a waiting state; this counts *questions*. They come apart in two
 * directions and each was a real hole:
 *
 * - A request with no `thread_id` — a command you typed that a rule held, or a trigger's
 *   command — belongs to no Thread and was counted nowhere at all.
 * - A Thread holding three requests is one agent and three decisions, and reporting "1
 *   waiting" hid two of them.
 *
 * So this sits *beside* the Thread count and never replaces it. "Two agents are waiting
 * on you" and "there are five decisions to take" are both true and neither implies the
 * other.
 *
 * Oldest first, which is the order the host already returns and the order a queue is
 * answered in. Deliberately **not** sorted by risk: a queue that reordered itself as
 * requests arrived would move the row under a pointer that was about to press Approve.
 */
export function pendingDecisions(state: WorkspaceState): api.ApprovalRequest[] {
  return state.pendingApprovals;
}

/**
 * Whether answering this request can still reach the thing that asked.
 *
 * `holds_until` absent means it waits for as long as you take — the ACP gate and the
 * `can_use_tool` bridge — so the answer is always yes. Where a deadline is set, it is
 * Claude Code's hook, whose client gives up after five seconds; a person reading an inbox
 * will usually arrive after it has passed.
 *
 * A row that has passed is **not** removed and **not** disabled. The decision is still
 * worth taking: it is recorded, a standing grant is created if one was asked for, and the
 * agent's retry meets it. What the row must not do is imply it will stop the attempt that
 * has already gone.
 *
 * `now` is passed in rather than read, so the claim is testable without waiting.
 */
export function answerStillReaches(request: api.ApprovalRequest, now: number): boolean {
  if (!request.holds_until) return true;
  const until = Date.parse(request.holds_until);
  // An unparseable stamp is treated as still reachable. Of the two ways to be wrong,
  // telling somebody their answer arrived too late when it did not is the one that stops
  // them answering at all.
  return !Number.isFinite(until) || now <= until;
}

/**
 * Milliseconds until a held request's hold runs out, or NaN when it has none or it will not
 * parse: what a view times its redraw by, so it says "too late" the moment that is true.
 */
export function holdEndsIn(request: api.ApprovalRequest, now: number): number {
  return Date.parse(request.holds_until ?? "") - now;
}

/**
 * How long a held request was held for, as a person reads it: whole seconds, or a half
 * where the hold is short enough for the half to matter. Read off the request rather than
 * a constant, because the hold depends on the runtime that asked.
 */
export function holdSeconds(request: api.ApprovalRequest): string {
  const held =
    (Date.parse(request.holds_until ?? "") - Date.parse(request.created_at)) / 1000;
  if (!Number.isFinite(held) || held <= 0) return t("store.aFew");
  return held < 10 ? String(Math.round(held * 2) / 2) : String(Math.round(held));
}

/**
 * One row of the sidebar's waiting slot: who is waiting, for what, and where to go.
 *
 * Derived on every read and stored nowhere, for the reason the bell's list was: a stored
 * list is a second copy of facts the store already holds, and a decision answered
 * somewhere else would leave a row nothing told about it.
 */
export interface WaitingItem {
  id: string;
  /** The Thread's title, or null for a command no agent is behind. */
  agent: string | null;
  kind: "approval" | "question" | "plan" | "review" | "waiting";
  /** What it needs, in one line: the command, or the state in words. */
  needs: string;
  /** The pane the Thread sits in. Null sends a click to the place the answer is. */
  paneId: string | null;
  /** The Thread it is about, which a Role filter on Agents can leave out. */
  threadId: string | null;
  /** Waits on a screen this project has switched off, and no agent of this window asked (#1070). */
  from?: "orbit" | "verdict";
}

/** Who or what an item is from, in the words its row opens with. */
export function waitingName(item: WaitingItem): string {
  if (item.from) return t(`waiting.from.${item.from}`);
  return item.agent ?? t("waiting.command");
}

/**
 * Everything waiting on you, agents first.
 *
 * **One row per agent, from {@link threadsNeedingUser}**, so the slot, the Dock badge, the
 * Agents surface's heading and the live region count the same Threads. A Thread holding
 * three requests is one row naming the oldest, because the slot answers "who" and the
 * Agents surface answers "how many questions".
 *
 * **Then one row per request no waiting Thread is behind**: a command you typed that a
 * rule held, or a trigger's. It is not an agent and is not counted as one, unless a Thread
 * this window knows asked for it. It is listed because "Nothing is waiting on you" beside a held command would be false.
 */
export function waitingItems(state: WorkspaceState): WaitingItem[] {
  const waiting = threadsNeedingUser(state);
  const planned = new Set(threadsAwaitingPlan(state).map((thread) => thread.id));
  const items: WaitingItem[] = waiting.map((thread) => {
    const request = state.pendingApprovals.find((r) => r.thread_id === thread.id);
    const base = { id: `thread:${thread.id}`, agent: thread.title, paneId: paneToAnswer(state, thread), threadId: thread.id };
    // A request first: a Thread that proposed a plan an hour ago and now holds a command
    // is waiting on the command, and its row has to name it.
    if (request) return { ...base, kind: "approval", needs: request.action };
    const needs = threadStatus(thread, state.pendingApprovals).label;
    if (planned.has(thread.id)) return { ...base, kind: "plan", needs };
    return {
      ...base,
      kind:
        thread.state === "awaiting_input"
          ? "question"
          : thread.state === "review_required"
            ? "review"
            : "waiting",
      needs,
    };
  });

  const behind = new Set(waiting.map((thread) => thread.id));
  for (const request of state.pendingApprovals) {
    if (request.thread_id !== null && behind.has(request.thread_id)) continue;
    // A Thread whose state has not said it waits still asked for this: "A command you ran"
    // beside an agent's own `git push` named the wrong author.
    const asker = request.thread_id === null ? undefined : state.threads[request.thread_id];
    if (asker) behind.add(asker.id);
    // A pane can show a Thread this window has no row of, and its card is then the only one.
    const pane = (asker && paneToAnswer(state, asker)) ?? paneForRequest(state, request);
    items.push({
      id: `approval:${request.id}`,
      agent: asker?.title ?? (pane && state.panes[pane]?.title) ?? null,
      kind: "approval",
      needs: request.action,
      paneId: pane,
      threadId: request.thread_id,
    });
  }
  items.push(...state.hiddenWaiting);
  return items;
}

/** Whether the Agents surface, filtered by Role as it is now, draws a request of this Thread. */
export function onAgents(state: WorkspaceState, threadId: string | null): boolean {
  const filter = state.agentsRoleFilter;
  return !filter || (threadId !== null && state.threads[threadId]?.role?.id === filter.id);
}

/** One thing that is wrong, in a sentence, and where a click on it goes. */
export interface Problem {
  id: string;
  sentence: string;
  goTo: { surface: Surface } | { paneId: string };
}

/**
 * What the sidebar's problem row has to say, and nothing when nothing is wrong.
 *
 * Three sources in phase 2 of spec 048: a daemon this window can no longer reach, errors
 * logged since Diagnostics was last looked at, and a remote session that has ended. The
 * two Block faults the status bar draws join when the status bar goes.
 *
 * **A lost daemon is never worded as an exit.** The window knows it cannot reach those
 * panes and does not know whether their processes are running, so the sentence is about
 * the connection and names no process.
 */
export function problems(state: WorkspaceState): Problem[] {
  const out: Problem[] = [];
  const lost = state.environment?.supervisor?.lost;
  if (lost) {
    out.push({
      id: "daemon",
      sentence: t("problem.daemonLost", { reason: lost }),
      goTo: { surface: "diagnostics" },
    });
  }
  if (state.failedDelivery) {
    const failed = state.failedDelivery;
    out.push({
      id: `delivery:${failed.id}`,
      sentence: t("problem.deliveryFailed", { channel: failed.channel, outcome: failed.outcome }),
      goTo: { surface: "settings" },
    });
  }
  if (state.unseenLogErrors > 0) {
    out.push({
      id: "log",
      sentence: t("problem.logErrors", { n: state.unseenLogErrors }),
      goTo: { surface: "diagnostics" },
    });
  }
  for (const pane of Object.values(state.panes)) {
    if (pane.remote && pane.exited && !pane.connecting) {
      out.push({
        id: `remote:${pane.id}`,
        sentence: t("problem.remoteEnded", { host: pane.title }),
        goTo: { paneId: pane.id },
      });
    }
    // The two Block faults the status bar drew (spec 048 phase 3 removed the bar). Each is
    // the pane's own sentence, so this row and the pane cannot word one observation twice;
    // the second only where the first is not, because a pane recording nothing has nothing
    // to say about where it cannot draw them.
    if (pane.noBlocksReason) {
      out.push({ id: `blocks:${pane.id}`, sentence: pane.noBlocksReason, goTo: { paneId: pane.id } });
    } else if (pane.unplacedBlocksReason) {
      out.push({
        id: `unplaced:${pane.id}`,
        sentence: pane.unplacedBlocksReason,
        goTo: { paneId: pane.id },
      });
    }
  }
  return out;
}

/**
 * The keymap in force, for any component that names a chord on screen.
 *
 * Here rather than in `keymap.ts`, which reads no storage and knows nothing about
 * React, and here rather than in `App.tsx`, which several of the components that draw
 * a hint would have to import backwards to reach it.
 *
 * Subscribed to the overrides and the user-authored list alone, so drawing a hint does
 * not re-render on every unrelated change; `keymapFor` caches on the pair, so this is
 * the instance `App` resolves keystrokes against and not a second copy that could
 * answer differently. Every chord the interface displays is a `keysFor` lookup through
 * this — a chord written out as a literal keeps its shape after the binding moves, and
 * the hint then names a key that does something else.
 */
export function useKeymap(): Keymap {
  return keymapInForce({
    keybindings: useWorkspace((s) => s.keybindings),
    customKeybindings: useWorkspace((s) => s.customKeybindings),
    ghostty: useWorkspace((s) => s.ghostty),
    appearance: {
      tmuxKeys: useWorkspace((s) => s.appearance.tmuxKeys),
      commandField: useWorkspace((s) => s.appearance.commandField),
    },
  });
}
