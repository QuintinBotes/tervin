/**
 * The workspace shell.
 *
 * Structured as **surfaces**, not as a permanent multi-column layout: the top bar
 * switches between Terminal, Plan, Agents, Review and History, and exactly one is
 * on screen at a time.
 *
 * Geometry here is not approximate: top bar 44, tab strip 29, status rail 26,
 * controls 26/28, one shadow in the entire product. See docs/DESIGN.md.
 *
 * ## Keys the terminal owns
 *
 * A binding Tervin does not implement must reach the shell. `runAction` returns
 * whether it handled the action, and only a handled action calls
 * `preventDefault` — so Ctrl-A, Ctrl-E, Ctrl-K, Ctrl-W, Escape and Tab keep
 * working inside vim, emacs and readline, which is the difference between a
 * terminal and a terminal-shaped widget.
 */

import { Check, ChevronDown, ChevronRight, Pause, Pin, Plus, Radio } from "lucide-react";
import {
  Fragment,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";
import * as api from "./lib/api";
import { open } from "@tauri-apps/plugin-dialog";
import {
  applyTheme,
  approvalSheetOpen,
  defaultPaneFields,
  describeError,
  describeHost,
  inspectorVisible,
  keyContextFor,
  holdEndsIn,
  keyedApproval,
  paneHoldsApproval,
  newPaneCwd,
  paneLookedAt,
  panePlaces,
  passwordWaits,
  profileAppearance,
  runningInPanes,
  tabDisplayTitle,
  tabFullTitle,
  threadsNeedingUser,
  nextPaneWantingYou,
  useKeymap,
  useWorkspace,
  zoomHides,
  DEFAULT_APPEARANCE,
  type Appearance,
  type ClipboardRequest,
  type FinishedBlock,
  type Pane,
  type Surface,
  type PendingClose,
  type Tab,
  type ThreadView,
  heldIfAgent,
  drawsThread,
  paneWantsYou,
  rereadSetting,
} from "./lib/store";
import { rereadSettingsSets } from "./lib/settingssets";
import type { LaunchConfiguration } from "./lib/layouts";
import type { SavedPane, TabColour } from "./lib/session";
import { findPalette } from "./design/themes";
import { containTab } from "./lib/focustrap";
import { beginReorderDrag } from "./lib/reorder";
import "./lib/passwordnotice";
import { useMasked } from "./lib/cover";
import { programStatusLabel, t } from "./lib/strings";
import { followLanguage } from "./lib/language";
import { endPane, endTab, followed, newTmuxTab } from "./lib/tmuxtabs";
import { splitBeside } from "./lib/ctlsplit";
import { holdingKeyboard } from "./lib/panemove";
import { setUpShell } from "./terminal/farshell";
import { giveBack } from "./terminal/heldkeys";
import { watchScreen } from "./terminal/sharedscreen";
import { stepLayout } from "./lib/layoutundo";
import { lineFromEvent } from "./lib/logfeed";
import {
  endsSpace,
  focusBeside,
  moveTabsToSpace,
  newSpace,
  nudge,
  stepOut,
  stepSpace,
  toggleDock,
  toggleFloat,
} from "./lib/asides";
import { frontTab, panesWith, spaceHere, stripTabs, type DockSide } from "./lib/spaces";
import { joinNeighbour, leaveInnerTabs, newInnerTab } from "./lib/innertabs";
import { listPanes, serialise as serialisePaneTree, type PaneDirection } from "./lib/panes";
import { keymapInForce } from "./lib/ghostty";
import {
  ACTION_STATUS,
  formatChord,
  matchesChord,
  parseChord,
  parseSendText,
  type KeyBinding,
  type KeyContext,
  type Keymap,
} from "./lib/keymap";
import {
  backendPaneId,
  checkpointSerialiser,
  clearPane,
  copyJoined,
  showCovered,
  goToBlock,
  goToBookmark,
  paneIdForBackendPane,
  terminalIn,
  paneObservability,
  scrollbackKey,
  hintKey,
  ignoreSuggested,
  lineToComplete,
  takeSuggestedWord,
  toggleCommandField,
  toggleHints,
  togglePaneMouse,
  selectAllInPane,
  dropOutside,
  sendToWindow,
  serialisePane,
  stepPaneAccess,
  paneTerminal,
  submitToPane,
  toggleScrollback,
  useAltScreen,
} from "./components/TerminalPane";
import { useOtherWindows } from "./components/otherwindows";
import { listenForMoves, takeMoves } from "./lib/windowmove";
import { livePorts } from "./lib/steprunner";
import {
  recordTriggerFire,
  reportTriggerMatch,
  runTriggerCommands,
  startTriggerThreads,
  watchFinishedBlocks,
  type TriggerFirePorts,
  type TriggerNoticePorts,
  type TriggerRunPorts,
  type TriggerThreadPorts,
} from "./lib/triggers";
// `ui/src/shell/` is the furniture the design draws around a surface. `Shell` is the frame
// the window is: the sidebar, the surface area beside it and the toast host.
import { isOff, useExtras, useProjectExtras } from "./lib/extras";
import { useNoticeMuteReads } from "./lib/noticemutes";
import { MutedMark } from "./surfaces/terminal/MutedMark";
import { folderColourAt, folderName, loadFolderColours, setFolderColour, useFolderColours } from "./lib/foldercolours";
import { broadcastIn } from "./lib/broadcasttabs";
import { rangeTo, toggled } from "./lib/taborder";
import { dictationKey, dictationTarget, toggleDictation } from "./lib/dictation";
import { actingOn, pickTabs, usePickedTabs } from "./surfaces/terminal/pickedtabs";
import { sideTabRow, tabMatches, useSideTabFacts, useSideTabReads } from "./surfaces/terminal/sidetabs";
import { SideTabFacts, SideTabSearch } from "./design/tervin/SideTabFacts";
import { cycleTab } from "./surfaces/terminal/tabcycle";
import { CopyCovered } from "./design/tervin/CopyCovered";
import { TabMenu } from "./design/tervin/TabMenu";
import { Shell } from "./shell/Shell";
import { Button } from "./components/ui/button";
import { ApprovalSheet } from "./components/ApprovalSheet";
import { OncePagesAway } from "./components/PagePane";
import { ThreadForms } from "./components/ThreadForms";
import { ContextInspector } from "./components/ContextInspector";
import { CommandPalette } from "./components/CommandPalette";
import { UniversalSearch } from "./components/UniversalSearch";
import { KeyReference } from "./components/KeyReference";
import { closeWelcome, Welcome, welcomed } from "./components/Welcome";
// The tab strip's finished marker and a Block's own row have to agree about what
// "failed" looks like, so they read the status through the same function — and the
// same for a program's OSC 9;4 progress, whose wording the strip must not re-derive.
import { progressLabel, progressTitle, toneForStatus } from "./components/BlocksPanel";
// Board is kept in the first chunk, and the reason it arrived with no longer holds: every
// launch opened here until `store.ts` moved the default to the Terminal, and a lazy Board
// then would have put a fetch in front of the first frame. It is static still because
// nobody has measured the launch with it split out, and `docs/PERFORMANCE.md`'s figures
// were taken with it in the entry: moving it is a change to those numbers and gets its
// own measurement.
import { BoardSurface } from "./surfaces/board/BoardSurface";
// Terminal is `surfaces/terminal/`, and the three columns are its composition rather
// than this file's: the well keeps every rule it had, and Threads and the dock arrive
// beside it. `ExplorerColumn` below is exported for it, because it is still shared with
// the surfaces that have not been re-composed yet.
//
// Static where the other surfaces are lazy, and for two reasons that are both about this
// surface being the one that is never unmounted. Its chunk would be fetched on every
// launch whatever the reader opened first, so a dynamic import would move the fetch rather
// than avoid it; and inside the single `Suspense` boundary below, an unconditional child
// suspends the whole switch, so whatever surface was up would wait at every launch on one
// nobody had asked for. The boundary's own comment carries the third reason, which is what
// React does to a suspended boundary's existing children.
//
// It is also a cycle: this module imports `ExplorerColumn` and `TabStrip` back out of
// this file.
import { TerminalSurface } from "./surfaces/terminal/TerminalSurface";
import { FileExplorer, type ExplorerSurface } from "./components/FileExplorer";
import { beginAxisDrag } from "./lib/drag";
import { ConnectionsPanel } from "./components/ConnectionsPanel";
import { SavedCommands } from "./components/SavedCommands";
import { SavedPrompts } from "./components/SavedPrompts";
import { WebPage } from "./components/WebPage";
import { KeptSignIns } from "./components/KeptSignIns";
import { WorkspaceDirectory } from "./components/WorkspaceDirectory";
import { Notebook } from "./components/Notebook";
import { Workflows } from "./components/Workflows";
import { MarkdownView } from "./components/MarkdownView";
import { CommandHistory } from "./components/CommandHistory";
import { TabTemplates } from "./components/TabTemplates";
import { openLinked, showWaitingLinks } from "./components/openedlink";
import { newWindow, openChosenTab, openWindowOpening, openWorktreeTab } from "./components/templatestart";
import { arrangementOf, asksFirst } from "./lib/templates";
import type { NewPlace } from "./lib/startfolder";
import { CommandFileSheet, dismissCommandFile, showNextCommandFile } from "./components/CommandFileSheet";
import { DescribeCommand } from "./components/DescribeCommand";
import { PasteHistory } from "./components/PasteHistory";
import { DirectoryJump } from "./components/DirectoryJump";
import { CompletionMenu } from "./components/CompletionMenu";
import { GitPanel } from "./components/GitPanel";
import { HostProject } from "./components/HostProject";
import { HostText } from "./components/HostText";
import { vimTakesEscape } from "./components/vimkeys";
import { openFind } from "./components/CodeEditor";
import { useWindowFiles } from "./components/windowfiles";
import { contentPane } from "./lib/filepane";
import { conversationOf } from "./lib/session";

/**
 * The surfaces that are fetched when somebody opens them, rather than before the first
 * frame.
 *
 * `docs/PERFORMANCE.md` measured 158 ms of bundle evaluation between the page's
 * `timeOrigin` and the startup effect, on a single chunk of 2.2 MB, and named the split as
 * the fix that number pointed at: most of what was evaluated draws a surface nobody had
 * opened. Each of these is its own chunk now, and the section "The surfaces load when
 * opened" in that document is the measurement either side.
 *
 * Two are deliberately not here and each says so at its import: `TerminalSurface`, which is
 * never unmounted and so would be fetched on every launch anyway, and `BoardSurface`, which
 * was the surface every launch opened on and has not been measured split out since.
 * `app.codesplit.test.ts` holds all three lists, and the reason beside each exception.
 *
 * `.then` per module because these are named exports and `lazy` wants a default. Written
 * out rather than generated from `SURFACES`: a template literal inside `import()` is a
 * dynamic specifier, and the bundler answers it by putting *every* module the pattern could
 * match into the graph, which is the opposite of the thing being asked for here.
 */
const ReviewSurface = lazy(() =>
  import("./surfaces/review/ReviewSurface").then((m) => ({ default: m.ReviewSurface })),
);
const HistorySurface = lazy(() =>
  import("./surfaces/history/HistorySurface").then((m) => ({ default: m.HistorySurface })),
);
const DiagnosticsSurface = lazy(() =>
  import("./surfaces/diagnostics/DebugSurface").then((m) => ({ default: m.DebugSurface })),
);
const UsageSurface = lazy(() =>
  import("./surfaces/usage/UsageSurface").then((m) => ({ default: m.UsageSurface })),
);
const SettingsSurface = lazy(() =>
  import("./surfaces/settings/SettingsSurface").then((m) => ({ default: m.SettingsSurface })),
);
const AgentsView = lazy(() =>
  import("./surfaces/agents/AgentsSurface").then((m) => ({ default: m.AgentsSurface })),
);
const GraphSurface = lazy(() =>
  import("./surfaces/graph/GraphSurface").then((m) => ({ default: m.GraphSurface })),
);
const PinnedAgents = lazy(() =>
  import("./surfaces/agents/PinnedAgents").then((m) => ({ default: m.PinnedAgents })),
);

/**
 * Every Block that finishes, which is how both trigger actions learn that the command a
 * match happened in has ended.
 *
 * One subscription for the session, started in the effect below rather than per wait —
 * see {@link watchFinishedBlocks}, which is where the argument for that lives.
 */
const onBlockFinished = (handler: (block: api.BlockSummary) => void) =>
  api.on<api.BlockSummary>("block://finished", handler);

/**
 * What running a matched trigger's command needs from the rest of the workspace.
 *
 * Assembled here because `lib` does not import `components`, and two of the answers —
 * which pane the host's id names, and how to write into it — can only come
 * from the module that owns the terminals. The same wiring `Workflows` and `Notebook`
 * do for a sequence a person started; the argument for every refusal in it is in
 * `lib/steprunner.ts`, and the argument for a trigger going through that route rather
 * than around it is in `lib/triggers.ts`.
 */
const triggerPorts: TriggerRunPorts = {
  // A match arrives while the command it matched is still the pane's foreground
  // process, so this is what the command waits for before it is typed at a prompt.
  onBlockFinished,
  paneFor: (backendPaneId) => {
    const paneId = paneIdForBackendPane(backendPaneId);
    if (!paneId) return null;
    // The pane's own directory, so `rm -rf build` is classified where it would run
    // rather than against the project root.
    return { paneId, cwd: useWorkspace.getState().panes[paneId]?.cwd ?? null };
  },
  // A sequence a person started, from the store's one slot. A trigger firing into a
  // pane half way through a workflow would interleave a command with it, and the
  // workflow would then halt on a Block it did not submit — correctly, and for a
  // reason nobody could act on.
  busy: (paneId) => {
    const run = useWorkspace.getState().stepRun;
    return run !== null && run.paneId === paneId && run.phase !== "finished";
  },
  steps: () => livePorts(stepPaneAccess),
  say: (text) => useWorkspace.getState().pushNotice(text),
  now: () => Date.now(),
};

/**
 * What starting a Thread from a match needs from the rest of the workspace.
 *
 * Four calls to the host and one write to the store. The write is `upsertThread` and not
 * `setActiveThread`: a Thread that started itself has to be findable in the Deck, and
 * moving what somebody is reading because a build failed in another tab would be the
 * interface deciding what they should be looking at. `upsertThread` does fill an *empty*
 * selection, which is the composer's own rule and a workspace with nothing to displace.
 * The argument for the whole route — why it waits for the Block, and why a trigger
 * without the opt-in starts nothing — is in `lib/triggers.ts`.
 */
const triggerThreadPorts: TriggerThreadPorts = {
  // Every finished Block, unfiltered: the wait is for one Block by id, and the pane it
  // was in may be closed by then — which is what closes the Block.
  onBlockFinished,
  blockOutput: (blockId) => api.blockOutput(blockId),
  startThread: (request) => api.threadStart(request),
  registerThread: (started, title) => {
    useWorkspace.getState().upsertThread({
      id: started.thread_id,
      profileId: started.profile_id,
      runtimeId: started.runtime_id,
      title,
      state: "starting",
      events: [],
      capabilities: started.capabilities,
      permissions: started.permissions,
      info: null,
      // Where its edits land, so the Deck can say so from the moment it starts rather
      // than after the runtime first reports a directory.
      placement: started.placement,
    });
    void useWorkspace.getState().refreshThreadInfo(started.thread_id);
  },
  say: (text) => useWorkspace.getState().pushNotice(text),
  now: () => Date.now(),
};

/**
 * Where the `notify` action's one line per trigger goes.
 *
 * `replaceNotice` rather than `pushNotice`, because a trigger that is still matching has
 * one row that gets rewritten rather than a row per matched line — see
 * `reportTriggerMatch`, which is where the counting and the window live.
 */
const triggerNoticePorts: TriggerNoticePorts = {
  show: (previous, next, blockId) =>
    useWorkspace.getState().replaceNotice(previous, next, blockId),
  now: () => Date.now(),
};

/**
 * Where "this trigger last matched" is kept, for the Tasks surface to draw.
 *
 * The renderer is the only thing that sees every match — `trigger.rs` counts matches to
 * rate-limit them and keeps no timestamp — so this is the record, and it is this
 * window's. `recordTriggerFire` decides how often it may be written; without that bound
 * a trigger matching a build log would be a store write, and a re-render, per line.
 */
const triggerFirePorts: TriggerFirePorts = {
  record: (triggerId, at) => useWorkspace.getState().noteTriggerFired(triggerId, at),
  now: () => Date.now(),
};

/**
 * The surfaces, in the order the sidebar shows them, and which four are `primary`.
 *
 * Exported because the palette lists them too, and it used to list them from a literal
 * of its own: that copy fell a member behind, and History was the one surface a search
 * could not find. Two lists cannot disagree if there is one. That is why adding a surface
 * here is the whole of adding it to the sidebar, the palette and the dispatcher as well.
 *
 * **`primary` is where in the sidebar a member is drawn, not a second list.** The four a
 * working session moves between are rows of their own, with ⌘1 to ⌘4; the rest are in the
 * More menu at the foot. `marks_the_place_you_are_on_exactly_once_with_more_open_or_closed`
 * in `shell/shell.dom.test.tsx` walks every surface through both.
 *
 * **Eight since spec 048, and the four that left are still drawn.** Specs is a view of
 * Board, Runs and the Ledger are views of History, and each reads the commands it read as
 * a surface. Overview is removed. Spec 010 made it nine: Graph, under More.
 *
 * **All nine are built and reached the same way.** Usage was hidden, offered by no route,
 * while it was not built; spec 011 built it, and the flag went with its only member.
 */
// `optional` is one a project may switch off (#1070). Terminal and Settings never are: without them
// there is no way back.
export const SURFACES: { id: Surface; label: string; primary: boolean; optional?: true }[] = [
  // What a launch opens on, which is `store.ts`'s default.
  { id: "terminal", get label() { return t("app.terminal"); }, primary: true },
  { id: "board", get label() { return t("app.board"); }, primary: true, optional: true },
  // The question this surface answers, *what is waiting on you*, is the one with a
  // deadline attached: an ACP agent waits indefinitely, and a Claude Code hook waits about
  // a minute, or a few seconds on an older release, before the call is denied.
  { id: "agents", get label() { return t("app.agents"); }, primary: true, optional: true },
  { id: "review", get label() { return t("app.review"); }, primary: true, optional: true },
  // Commands, runs and decisions: what ran, what was launched, and what was answered.
  { id: "history", get label() { return t("app.history"); }, primary: false },
  // The agent graph at full width, which the Terminal's right-hand column previews.
  { id: "graph", get label() { return t("app.graph"); }, primary: false },
  // What was recorded about tokens, money and gates, and what is not drawn yet.
  { id: "usage", get label() { return t("app.usage"); }, primary: false },
  { id: "diagnostics", get label() { return t("app.diagnostics"); }, primary: false },
  { id: "settings", get label() { return t("app.settings"); }, primary: false },
];

/**
 * One terminal cell's width, in pixels, per pixel of mono font size.
 *
 * Measured rather than chosen, because a threshold nobody measured is a number that
 * looks like evidence and is not. The measurement is a real xterm instance built the
 * way `TerminalPane` builds one, opened in WKWebView — the engine Tauri ships on macOS,
 * not the one a headless Chrome would have answered for — with the shell's own nesting
 * around it, sweeping window widths and asking `FitAddon.proposeDimensions()` for the
 * column count.
 *
 * On the machine this was measured on (macOS 26.0, Apple Silicon, 2x) none of the faces
 * `DEFAULT_APPEARANCE.fontFamily` names first are installed, so the chain resolves to
 * `ui-monospace`, and at `DEFAULT_APPEARANCE.fontSize` — 13 — one cell measures
 * **8.0361px**. That is the one point that was actually measured. The ratio holds at
 * other sizes because a monospace advance is a fixed fraction of the em by definition of
 * the font's metrics; only device-pixel rounding is non-linear, and at 2x that is a
 * quarter of a pixel per cell. Any other size is therefore an extrapolation from one
 * measurement rather than a second measurement, which is worth knowing before trusting
 * the threshold below to the pixel.
 */
const CELL_W_PER_FONT_PX = 8.0361 / 13;

/**
 * The narrowest well Tervin will leave standing, in columns.
 *
 * 80 is not a nostalgia figure: `git log`, `cargo` output and almost every `--help` page
 * assume it, and under it the well wraps the thing being read.
 */
const WELL_MIN_COLUMNS = 80;

/**
 * How often output that flowed since the last save is saved (spec 055, FR-005).
 *
 * The bound on what an unclean restart loses: at most this much of each pane's output. It is
 * also the bound on the writes, at most one row of 256 KiB per pane with new output per
 * interval, which for one pane streaming a log without pause is about 30 MB an hour and for an
 * idle pane is nothing. Shorter would write more for little; longer would lose a build's
 * last steps.
 */
const CHECKPOINT_MS = 30_000;

/**
 * Everything between the window edge and the well that is there whatever the user has
 * configured, in pixels.
 *
 * `--inspector-w` at 330, then the pane's own 8px on each side, the two 1px well
 * borders and xterm's 14px scrollbar gutter (32). Zone 2 had 14px of padding and a 14px
 * gap, 42 more, until spec 048 ran every surface to the window's edges.
 *
 * The gutter was 15 until xterm.js 6.0.0. `FitAddon` used to subtract the `Viewport`'s
 * own `scrollBarWidth`, which fell back to 15 whenever the measurement came out at zero,
 * and overlay scrollbars on macOS made that the answer every time. 0.11.0 reserves
 * `overviewRuler.width || 14` instead, with no measurement and no `Viewport` to ask, so
 * the well is one pixel wider than it was and this constant is one smaller.
 *
 * **The 14 is a copy of a constant inside `@xterm/addon-fit@0.11.0`**, and nothing here
 * can read it: it is a literal in the addon's own arithmetic, not a token, an option or
 * anything the addon exports. So it is held rather than trusted.
 * `reads_the_scrollbar_gutter_out_of_the_fit_addon_rather_than_trusting_the_number` in
 * `design/columns.test.ts` reads the number back out of the built `lib/addon-fit.js` and
 * fails when the dependency moves it, which is the only warning this line will get.
 */
const INSPECTOR_FIXED_CHROME = 362;

/**
 * The same chrome with the pinned Agents panel in the inspector's place: its 340px
 * (`design/screens/Wide.html`) and the pane's 32 (spec 048 T066).
 */
const PINNED_PANEL_FIXED_CHROME = 340 + 32;

/**
 * A vertical tab strip's width plus nothing else — it draws no border and no fill.
 *
 * `TabStrip` draws it and the arithmetic below reads it: a strip that got wider without this
 * would take the extra out of the well. Wide enough for a branch name of about 28 characters
 * under a tab's name (#974); it was 168 while a side tab was its name alone.
 */
const TAB_STRIP_W = 224;

/**
 * The sidebar's two widths, which stand between the window edge and every surface.
 *
 * Written once, here, and read by `shell/Sidebar.tsx` for the width it draws and by
 * `inspectorMinWidth` below for the arithmetic, so the two cannot disagree.
 */
export const SIDEBAR_W = { rail: 64, full: 256 } as const;

/**
 * The window width below which the sidebar is the 64px rail whatever was chosen.
 *
 * 1000 is the design's own figure ("collapsing to a 64px icon rail below about 1000px"):
 * at 900, the narrowest window, the full sidebar would leave the well 644px, which is
 * under eighty columns at the default font.
 */
export const RAIL_BELOW = 1000;

/** Whether the sidebar is drawn as the rail: the window forces it, or the person chose it. */
export function sidebarIsRail(windowWidth: number, railExpanded: boolean): boolean {
  return windowWidth < RAIL_BELOW || !railExpanded;
}

/**
 * The width below which zone 4, the context inspector, force-closes.
 *
 * Derived per call rather than frozen into a constant, because three of its four terms
 * are user controls. It was a constant — 1048, correct at the default mono size with the
 * explorer hidden and the tabs on top — and the comment defended it by reasoning about
 * font *family*, concluding that a narrower face only ever leaves more columns and so
 * the error runs towards closing early. Three axes it did not consider run the other
 * way, and each of them is a control on the Appearance panel:
 *
 *  - **Font size.** `terminal.zoomIn` and `zoomOut` move it between 9 and 32 and a
 *    terminal profile can set it outright. At 20 a cell is ~12.4px, so 80 columns wants
 *    ~990px and the threshold is ~1395 — at 1100px the old constant kept the inspector
 *    open beside a 56-column well.
 *  - **The file explorer**, which sits between the window edge and the well when it is
 *    on, at `listColumnWidth` (320 by default) plus its 1px rule and the 5px handle.
 *  - **A vertical tab strip**, `TAB_STRIP_W` on the left or the right, likewise.
 *  - **The sidebar**, which is the only one of the four that is always drawn: 256 with its
 *    labels, 64 as the rail. The full width takes 192px more out of the well, so the
 *    inspector has to close 192px sooner beside it.
 *
 * The two columns are the Terminal surface's, and they are counted whatever surface is
 * showing on purpose: a threshold that changed as the user walked between surfaces would
 * open and close the column under them, and over-closing is the direction this threshold
 * has always erred in.
 */
function inspectorMinWidth(
  appearance: Appearance,
  listColumnWidth: number,
  rail: boolean,
  fixedChrome = INSPECTOR_FIXED_CHROME,
): number {
  const well =
    WELL_MIN_COLUMNS *
    (appearance.fontSize * CELL_W_PER_FONT_PX + appearance.letterSpacing / (window.devicePixelRatio || 1));
  const tabs =
    !appearance.tabStripHidden && (appearance.tabBarPosition === "left" || appearance.tabBarPosition === "right")
      ? TAB_STRIP_W
      : 0;
  // The same clamp `ExplorerColumn` applies to the stored width, plus the 1px rule it
  // draws and the 5px `ColumnHandle` beside it.
  const explorer = appearance.explorerVisible
    ? Math.max(180, Math.min(listColumnWidth, 520)) + 6
    : 0;
  const sidebar = rail ? SIDEBAR_W.rail : SIDEBAR_W.full;
  // The fixed chrome counts the pane's own space as it is by default.
  const space = 2 * (appearance.terminalPaddingX - DEFAULT_APPEARANCE.terminalPaddingX);
  return Math.ceil(fixedChrome + well + space + tabs + explorer + sidebar);
}

/**
 * How many frames {@link openAudit} looks for the audit's fold before it gives up: about a
 * second at 60 Hz, which a lazy Settings chunk read from the app's own bundle arrives well
 * inside. Giving up leaves the person on Settings with the fold closed, which is one press
 * from the audit and claims nothing.
 */
const AUDIT_REVEAL_FRAMES = 60;

/**
 * Open the audit log, which is in Settings › Approvals under the section's fold.
 *
 * shortcut: reaches into the lazy Settings surface through the DOM, as Settings' own
 * `showAppearance` does; a store field Settings reads would be the upgrade if a second
 * caller needs to open a fold.
 */
function openAudit(): void {
  useWorkspace.getState().setSurface("settings");
  let frames = 0;
  const reveal = () => {
    const fold = document.querySelector<HTMLDetailsElement>(
      '[data-testid="settings-fold-approvals-more"]',
    );
    if (!fold) {
      frames += 1;
      if (frames < AUDIT_REVEAL_FRAMES) requestAnimationFrame(reveal);
      return;
    }
    fold.open = true;
    fold.scrollIntoView?.({ block: "start" });
  };
  requestAnimationFrame(reveal);
}

/*
 * There is one breakpoint in this file, `RAIL_BELOW`, and it moves the sidebar and nothing
 * else. `NARROW = 860` used to hide a two-column surface's supporting column and was
 * deleted when the window's minimum made it unreachable; the minimum is 900 since spec
 * 048 and no surface collapses a column on it. `inspectorMinWidth` is not a breakpoint but
 * arithmetic against the well's eighty columns.
 */

export default function App() {
  const s = useWorkspace();
  const bootstrapped = useRef(false);

  // Theme as CSS variables: one style recalculation, no reflow, no flash.
  //
  // The *effective* theme, which is not always the one in the picker: with sync on it
  // is light or dark according to the observed system.
  //
  // The custom-palette registry is deliberately *not* an input here any more. Before
  // spec 20.4 it was, because a saved edit could change the colours the workspace itself
  // was drawn in without changing any id; a palette cannot do that. Everything this
  // effect writes comes from one of two module constants, so the only things that can
  // move it are the record and the observed system.
  //
  // A layout effect, so it runs before every pane's effects in the same commit: a pane
  // reads the terminal colours off the `dark` class this sets (`toXtermTheme`), and a
  // child's ordinary effect runs before its parent's.
  useLayoutEffect(() => {
    applyTheme(s.appearance, s.systemAppearance);
    const root = document.documentElement;
    root.style.setProperty("--font-mono", s.appearance.fontFamily);
    root.style.setProperty("--font-mono-size", `${s.appearance.fontSize}px`);
    root.style.setProperty("--font-mono-line-height", String(s.appearance.lineHeight));
    root.style.setProperty(
      "--mono-ligatures",
      s.appearance.ligatures ? "common-ligatures" : "none",
    );
  }, [s.appearance, s.systemAppearance]);

  useEffect(followLanguage, []);

  const interfaceZoom = s.appearance.interfaceZoom;
  useEffect(() => {
    api.setInterfaceZoom(interfaceZoom).catch((e: unknown) =>
      useWorkspace.getState().pushNotice(t("settings.interfaceZoom.failed", { reason: describeError(e) })),
    );
  }, [interfaceZoom]);

  // Recomputed on render because the terminal font size, the explorer and the tab strip
  // all move it, and all three are controls the user reaches without touching the window.
  //
  // The sidebar's term is the choice and not the window: asking the window whether the
  // sidebar is the rail, to decide a threshold the window is then compared with, would
  // make the answer depend on itself. Below `RAIL_BELOW` the inspector is closed either way.
  const inspectorMin = inspectorMinWidth(s.appearance, s.listColumnWidth, !s.railExpanded);
  const pinnedPanelMin = inspectorMinWidth(
    s.appearance,
    s.listColumnWidth,
    !s.railExpanded,
    PINNED_PANEL_FIXED_CHROME,
  );

  useEffect(() => {
    const onResize = () => {
      // The layout's answer to the inspector question, kept apart from the user's:
      // `inspectorOpen` is not touched here, so a window dragged narrow and back wide
      // again reopens exactly what was asked for. `getState` rather than `s`, so the
      // listener does not close over a store snapshot it would then hold stale.
      useWorkspace.getState().setInspectorForceClosed(window.innerWidth < inspectorMin);
      useWorkspace.getState().setAgentsPanelForceClosed(window.innerWidth < pinnedPanelMin);
    };
    // Once on mount and once on every threshold change, because neither a window that is
    // *already* narrow nor a ⌘= that made the font too big for the window it is in fires
    // a `resize` — and the inspector's persisted state is read during startup, so without
    // this a laptop that had it open would draw a squeezed well until the first drag.
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // Swapping the listener costs a pair of calls and happens on a zoom step or a drag of
    // the explorer's edge, both of which already write to the store on every step.
  }, [inspectorMin, pinnedPanelMin]);

  // The first-run page, at a launch on a machine that has never closed it.
  useEffect(() => {
    if (!welcomed()) useWorkspace.getState().setWelcome(true);
  }, []);

  // Startup. Guarded by a ref, not state: StrictMode runs effect → cleanup →
  // effect within one commit, so a state flag still reads its old value.
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;

    void (async () => {
      await s.loadAppearance();
      await Promise.all([
        s.refreshEnvironment(),
        // What the open project's committed `.tervin/` holds. Read at startup because
        // that is when a directory of somebody else's commands has to be *mentioned* —
        // it puts a sentence on the notice rail and nothing else. Reading it is the
        // user's move, and running any of it needs an answer to the question that
        // sentence points at: this call cannot start anything, and the routes that can
        // refuse until consent is on record for the directory as it is now.
        s.refreshWorkspaceDir(),
        s.refreshBlocks(),
        // Both task producers run inside `AppState::new`, before there is a window to
        // announce to, so the startup index walk and the retention prune are already
        // over by the time the subscription below exists. Read once here or they are
        // invisible for the whole session.
        s.refreshTasks(),
        // Before any pane is made, and that order is load-bearing rather than tidy:
        // `makePane` reads the default terminal profile synchronously, so a first pane
        // opened before this landed would be a plain login shell in a workspace whose
        // default says otherwise — and nothing afterwards would correct it.
        s.refreshTerminalProfiles(),
      ]);
      // The Deck's own history, which is not waited on: it is a database read that
      // costs nothing on screen until it lands, and a window should not hold its first
      // pane back for it. Not part of `restoreSession` either — that is gated on a
      // setting about panes.
      // Then the agents that went on while Tervin was closed, whose rows those are (#911).
      void s.loadRecentThreads().then(() => s.takeBackThreads());
      // Agent discovery, which is not waited on either, and this line is the one with a
      // measurement behind it. It spawns a subprocess per configured agent and probes
      // four local model endpoints over HTTP, and inside the `Promise.all` above it
      // measured 3351 ms of a 4006 ms cold start on the owner's machine — the whole of
      // the window between the bundle evaluating and the first pane's shell, because
      // `Promise.all` waits for the slowest of seven and the other six were done in
      // 100 ms. Moving it here took the same measurement to 627 ms, medians of nine
      // launches of a release bundle either side.
      //
      // Safe to not wait on because nothing that opens a pane reads what it writes:
      // `agentsDiscovery` starts `null` and Settings is its only reader, which already
      // draws the state where the probe has not answered. `refreshTerminalProfiles`
      // above is the one that genuinely must land first, and it still does.
      void s.refreshAgents();
      // The project's Git status, which is not waited on for the same reason and on the
      // same kind of evidence. It was the one call left in the `Promise.all` whose cost
      // this window does not control: `git_status` runs porcelain v2 over the working
      // tree, so what every pane queued behind was the size of somebody's repository.
      // Measured on this checkout — 790 tracked files, a working tree with a few edits —
      // it was 76 ms of the 76 ms the whole array took, while the other five settled in
      // 3-5 ms each. That is why they stay where they are and this one does not: a
      // `Promise.all` is only ever as quick as its slowest member.
      //
      // Medians of five launches of the e2e build restoring five panes, throwaway HOME,
      // this repository as the project: the first `ptySpawn` was asked for 889 ms after
      // the process started, and 825 ms after this line moved. Method and the rest of the
      // launch in docs/PERFORMANCE.md.
      //
      // Safe to not wait on by the same argument as `refreshAgents`, and it needs one
      // step fewer: `gitStatus` starts `null`, every reader already draws that state, and
      // the window has painted a frame in it before this effect runs at all — so what
      // moved is when the panes are made, not anything a user can see on screen.
      // `app.bootorder.dom.test.tsx` holds it there.
      void s.refreshGit();
      // Last session first, falling back to one fresh pane. Both are idempotent in
      // the store, so a remount or a double-invoked effect cannot open a second pane.
      // A window opened to be given a tab has that one, and no session or shell of its own (#980).
      const given = await listenForMoves();
      // One opened for a layout holds that and no older session under its label (#982).
      const opening = given ? { opened: true, cwd: undefined } : await openWindowOpening();
      const restored = opening.opened || (!opening.cwd && (await s.restoreSession(paneFromSaved)));
      if (!restored) s.ensureFirstPane(await heldIfAgent(makePane(opening.cwd, "window")));

      // The window now holds what it is going to hold, so it may start saving. Before
      // this line the store's `tabs` describe a window that has not opened yet, and the
      // debounced save below is perfectly capable of firing on them — it did, and it
      // wrote an empty session over the one this restore was about to read. See
      // `saveSession`.
      s.markBootstrapped();
      takeMoves();
      // One that Tervin was opened with has waited for the tabs of the last session.
      void showNextCommandFile();
      void showWaitingLinks();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Backend events, subscribed once; handlers read fresh state.
  useEffect(() => {
    const store = useWorkspace.getState;
    // Both trigger actions that wait for a command to end wait on this, and it is
    // subscribed here — at startup, before any command has been typed — rather than at
    // the moment a wait begins: `api.on` is an `invoke`, so a subscription asked for
    // while an event is being handled is not live until a round trip later, by which
    // time the Block of a command that ended on the line that matched has closed. See
    // `watchFinishedBlocks`.
    //
    // Deliberately not in `subs` and deliberately never disposed. It is one subscription
    // for the session, feeding waits that are module state and outlive any component —
    // and tearing it down on unmount would leave a remount holding a dead one.
    void watchFinishedBlocks({ onBlockFinished });
    // A dead Thread feed leaves the Deck looking live, so it is said once, with the way back.
    let feedLostSaid = false;
    const threadFeedLost = () => {
      if (feedLostSaid) return;
      feedLostSaid = true;
      store().pushToast({
        text: t("threads.feedLost"),
        tone: "bad",
        action: { label: t("threads.feedLost.reload"), onSelect: () => window.location.reload() },
      });
    };
    const subs = [
      // Task launch returns a board row, so the host announces its managed Thread
      // separately. Register from the running session's facts; loading disk history
      // here would mark this live runtime as interrupted by a restart.
      api.on<api.ThreadLaunched>("thread://launched", (thread) => {
        store().upsertThread({
          id: thread.thread_id,
          profileId: thread.profile_id,
          runtimeId: thread.runtime_id,
          title: thread.task_title,
          state: thread.state ?? "starting",
          events: [],
          capabilities: thread.capabilities,
          permissions: thread.permissions,
          info: null,
          paneId: null,
          storedOnly: false,
          interruptedByRestart: undefined,
          placement: thread.placement,
          role: thread.role ?? null,
          parentId: thread.parent ?? null,
          onTask: thread.on_task === true,
        });
        for (const notice of thread.attachment_notices) store().pushNotice(notice);
        void store().refreshThreadInfo(thread.thread_id);
      }, threadFeedLost),
      api.on<api.TervinEvent>("thread://event", (event) => {
        store().appendThreadEvent(event);
        // Not subject to the check inside `appendThreadEvent`, which holds an event for
        // a Thread this window has not registered yet rather than putting it on a
        // timeline. That event is exactly the kind of thing the log feed exists to show,
        // so the feed keeps every one it is handed, at the moment it is handed it.
        store().noteLogLine(lineFromEvent(event));
        if (event.payload.type === "permission.requested") {
          void store().refreshApprovals();
        }
      }, threadFeedLost),
      // What held an agent went away while this window had it (#911).
      api.on<api.HeldThread>("thread://held", (kept) => store().noteKept(kept)),
      api.on<{ threadId: string | null; eventId: string }>("thread://unstored", (p) => {
        if (p.threadId) store().noteEventUnstored(p.threadId, p.eventId);
      }),
      // A permission answered from the macOS notification banner or the menu-bar Deck,
      // which are the decisions this window does not take itself. The answer goes to
      // `noteApprovalAnswered`, which re-reads the pending set — what is still pending is
      // the rules engine's to know — and, first, publishes the host's word where anything
      // waiting on that request can hear it. Refreshing alone was what this used to do,
      // and it left every waiter hanging: a step sequence held for approval and then
      // approved from the banner sat there having done nothing.
      //
      // A press that decided nothing — a dismissed banner — says so and leaves the set
      // alone, because re-reading it would be a round trip to learn that nothing moved,
      // and publishing it would settle a wait on a question that is still on screen.
      api.on<api.ApprovalResolved>(api.APPROVAL_RESOLVED_EVENT, (p) => {
        if (p.notice) store().pushNotice(p.notice);
        // A refusal taken over the control socket was taken by nobody at this window, so it
        // is said, in the tool's own word for itself (spec 030). Every other producer sends
        // `via: null`: those answers were given here.
        if (p.via) {
          store().pushToast({
            text: t("approval.refusedVia", { tool: p.via }),
            tone: "info",
            action: { label: t("approval.refusedVia.audit"), onSelect: openAudit },
          });
        }
        if (p.result) {
          void store().noteApprovalAnswered(p.requestId, p.result, p.command, p.origin ?? null);
        }
      }),
      api.on<{ threadId: string; state: api.ThreadState }>(
        "thread://state",
        (p) => store().setThreadState(p.threadId, p.state),
        threadFeedLost,
      ),
      // A command from outside put to the person, or ended unanswered (#555).
      api.on<{ notice: string | null }>(api.CTL_REQUESTS_EVENT, (p) => {
        void store().refreshApprovals();
        if (p.notice) store().pushNotice(p.notice);
      }).then((unlisten) => {
        // One held before this window listened, or before it was reloaded, sends nothing more.
        void store().refreshApprovals();
        return unlisten;
      }),
      // A `.command` file from Finder (#985). Asked for once listening as well, because the one
      // Tervin was launched with was queued before this window could hear of it.
      api.on(api.COMMAND_FILE_EVENT, () => void showNextCommandFile()).then((unlisten) => {
        void showNextCommandFile();
        return unlisten;
      }),
      // A check may be waiting on a person, whichever surface is open.
      api.on<{ taskId: string; problem: string | null }>("board://checks", (p) => {
        void store().refreshApprovals();
        if (p.problem) store().pushNotice(p.problem);
      }),
      // A merge from the queue runs those checks too, and ends whichever surface is open.
      api.on<{ said: string | null }>(api.MERGE_EVENT, (p) => {
        void store().refreshApprovals();
        // Git's own words are on the queue's row; a notice of a dozen lines covers the row.
        if (p.said) store().pushNotice(p.said.split(/\s*Git said:/)[0]!);
      }),
      // What the tmux side of a control-mode attach did on its own: a rename follows
      // the window, a close ends the tab, and the stream ending marks every mapped
      // pane as having lost its connection — never as exited, because no exit was
      // observed. The pane's own mount handles the half only it can: the write gate
      // and the banner in the terminal.
      api.on<api.TmuxCcEvent>("tmuxcc://event", (event) => store().handleTmuxCcEvent(event)),
      // A `tervin://` link, or "Open in Tervin" from the Services submenu. The host has
      // already refused everything a link is not allowed to cause, and this is what is
      // left: the window catching up with a project that has already changed underneath
      // it, or opening a Thread — which the host cannot do, because a timeline is a
      // surface and the host has none.
      //
      // Adoption is `adoptProject`, the one path every route into a new root takes, so
      // this cannot come to describe a different set of caches than the picker does.
      // Not a call to `chooseProject` itself — that one opens a picker, and this project
      // was chosen by whoever sent the link. The environment is re-read here first for
      // the reason it is there: a link can land Tervin in a project whose shell
      // integration or `.tervin/` raises a notice the window has not been told about.
      api.on<api.LinkOpened>(api.LINK_OPENED_EVENT, (link) => {
        void openLinked(link);
      }),
      // The links that are for one window (#1003), asked for once listening as well, because the one
      // Tervin was launched with was held before this window could hear of it.
      api.on(api.LINK_WAITING_EVENT, () => void showWaitingLinks()).then((unlisten) => {
        void showWaitingLinks();
        return unlisten;
      }),
      // `tervin ctl open-tab`, validated before it was emitted: the host held the
      // directory to the same containment rule a `tervin://project` link passes, and
      // null is "the window chooses", which `makePane` answers with its default. The
      // surface moves for the reason `addNew` gives — a tab created behind another
      // surface reads as the verb having done nothing — and the user consented to
      // exactly this when they turned the socket on in Bridge.
      api.on<{ cwd: string | null }>(api.CTL_OPEN_TAB_EVENT, (p) => {
        const s = store();
        s.setSurface("terminal");
        // The tab first: a script that names no directory starts in the project, not beside a person.
        const tab = s.addTab();
        // Held as `split-pane`'s is: the script's yes is to a tab, not to starting an agent (#1043).
        void heldIfAgent(makePane(p.cwd ?? undefined, "tab")).then((pane) => {
          // Closed meanwhile, it is not opened again.
          if (store().tabs.some((t) => t.id === tab)) store().addPane(pane, tab);
        });
      }),
      // Another window is saving a layout of every window, and asks what this one holds (#982).
      api.on<{ id: string }>(api.ARRANGEMENT_ASK_EVENT, ({ id }) => {
        void api
          .arrangementAnswer({ id, window: api.windowLabel(), arrangement: arrangementOf(store()) })
          .catch((e: unknown) => store().pushNotice(describeError(e)));
      }),
      // `tervin ctl focus-pane` and its five siblings (#557). The host put each to Tervin
      // Rules, wrote its audit rows and checked a close against what it saw running before
      // emitting, so a close here does not ask again: asking would be the window overruling
      // the rule the person wrote. A close or a rename says who did it, since the person did not.
      api.on<api.CtlWindowAct>(api.CTL_WINDOW_EVENT, (p) => {
        const paneId = paneIdForBackendPane(p.paneId);
        if (!paneId) return;
        const s = store();
        const tab = s.tabs.find((each) => each.root && listPanes(each.root).includes(paneId));
        if (!tab) return;
        // A status is not something done to the person's window, so it raises no notice.
        if (p.verb === "set-status") {
          s.setExternalStatus(paneId, p.actor, p.name ?? "");
          return;
        }
        // Which space is on screen is the person's: nothing outside changes it (#930).
        const elsewhere = tab.space !== spaceHere(s);
        if (
          p.verb === "focus-pane" || p.verb === "focus-tab"
            ? elsewhere
            : (p.verb === "close-pane" || p.verb === "close-tab") &&
              endsSpace(s, tab, p.verb === "close-pane" ? [paneId] : listPanes(tab.root!))
        ) {
          s.pushNotice(t("app.notice.ctlSpaceRefused", { actor: p.actor, verb: p.verb }));
          return;
        }
        if (p.verb === "split-pane") {
          const { split } = p;
          if (!split) return;
          // Nobody pressed for this pane, so a default profile that starts an agent waits in it.
          void heldIfAgent(makePane(split.cwd)).then((pane) => {
            const opened = splitBeside(useWorkspace, paneId, split, pane);
            s.pushNotice(
              t(opened ? "app.notice.ctlActed" : "app.notice.ctlSplitRefused", {
                actor: p.actor,
                verb: p.verb,
              }),
            );
          });
          return;
        }
        if (p.verb === "focus-pane" || p.verb === "focus-tab") {
          s.setActiveTab(tab.id);
          if (p.verb === "focus-pane") s.setActivePane(paneId);
          s.setSurface("terminal");
          return;
        }
        // Checked again here, where the close happens: a command may have started, or a pane
        // joined the tab, between the host's look and this event. Only a rule that allowed
        // ending work lets a close past something running.
        if (p.verb === "close-pane" || p.verb === "close-tab") {
          const panes = p.verb === "close-pane" ? [paneId] : listPanes(tab.root!);
          const moved =
            p.verb === "close-tab" &&
            (p.panes ?? []).slice().sort().join("\n") !==
              panes.map((id) => backendPaneId(id) ?? id).sort().join("\n");
          if (moved || (!p.ending && runningInPanes(s, panes).length > 0)) {
            s.pushNotice(t("app.notice.ctlCloseRefused", { actor: p.actor, verb: p.verb }));
            return;
          }
        }
        // A split that collapses draws the pane left in a new place, as splitting does.
        if (p.verb === "close-pane") holdingKeyboard(() => flushSync(() => s.removePane(paneId)));
        if (p.verb === "close-tab") s.closeTab(tab.id);
        if (p.verb === "rename-pane") s.renamePane(paneId, p.name ?? "");
        if (p.verb === "rename-tab") s.renameTab(tab.id, p.name ?? "");
        if (p.verb === "group-tab") s.setTabGroup(tab.id, p.name ?? "");
        // A tab in no group has no group to collapse; nothing changed, so nothing is said.
        if (p.verb === "collapse-group" || p.verb === "expand-group") {
          if (!tab.group) return;
          s.setGroupCollapsed(tab.group, p.verb === "collapse-group", tab.space);
        }
        s.pushNotice(t("app.notice.ctlActed", { actor: p.actor, verb: p.verb }));
      }),
      // AppleScript's `run workflow`, which is the dictionary's answer to Terminal.app's
      // `do script`: a script may ask for the surface where a committed sequence is read,
      // and may not run one. The host resolved the name and wrote its audit rows before
      // emitting; what is left here is the opening, and it is the same act the command
      // palette's workflow rows perform — `setWorkflowsOpen` with a focus, taken by
      // `Workflows.tsx` once its listing has been read. One route, so there is no second
      // one that could quietly acquire a Return.
      api.on<{ name: string; path: string }>(api.SCRIPTING_RUN_WORKFLOW_EVENT, (p) => {
        store().setWorkflowsOpen(true, p.path);
      }),
      // `tervin ctl wait-text` beginning or ending on a pane the person attached (#986).
      api.on<api.CtlScreenWatch>(api.CTL_SCREEN_WATCH_EVENT, (p) => {
        const terminal = () => {
          const paneId = paneIdForBackendPane(p.paneId);
          return paneId ? terminalIn(paneId, null) : null;
        };
        watchScreen(p, terminal, store().pushNotice);
      }),
      // An agent someone started in a pane. Arrives before that Thread's events, which
      // the store holds rather than draws until it has been told the Thread exists.
      //
      // Translated here because this is the one place that knows both ids. `pane_id` on
      // the wire is the session `pty_spawn` named; the store's panes are keyed by the
      // ids `makePane` generated in this window, and until this line the two were used
      // interchangeably — which is why "Show the pane" was never drawn for any real
      // observed session. Null when no open pane holds that session, and the store keeps
      // it null rather than guessing: see `ThreadView.windowPaneId`.
      api.on<api.ObservedThread>(
        "thread://observed",
        (thread) =>
          store().observeThread(thread, thread.pane_id ? paneIdForBackendPane(thread.pane_id) : null),
        threadFeedLost,
      ),
      // Background work starting, and the same task again when it ends. Beside the
      // Thread feed because the Deck draws both: a task is the third thing the
      // workspace has in flight, and the only one with no pane and no conversation.
      api.on<api.BackgroundTask>(api.TASK_EVENT, (task) => store().noteTaskChanged(task)),
      // `agents.toml` or `mcp.json` changed under the running app. The host has already
      // decided what to keep — a file that does not parse leaves the configuration in
      // force and arrives here with `applied: false` — so this refetches only when
      // something actually moved, and otherwise just says what happened.
      api.on<api.ConfigReloaded>("config://reloaded", (p) => {
        if (p.notice) store().pushNotice(p.notice);
        if (p.file === "profiles" && p.applied) void store().refreshAgentProfiles();
        if (p.file === "terminals" && p.applied) void store().refreshTerminalProfiles();
        // The host has written the file's values into the rows; read them as at launch.
        if (p.file === "settings" && p.applied)
          void store().loadAppearance({ records: p.recorder === api.windowLabel() });
      }),
      // Another window changed a setting (#1022). One it keeps to itself is not read again here.
      api.on<api.SettingChanged>(api.SETTING_CHANGED_EVENT, ({ key, emptiesPasteHistory }) => {
        void rereadSetting(key, emptiesPasteHistory);
        rereadSettingsSets(key);
      }),
      // Spec 015: a Slack post the person switched on, and what came of it.
      api.on<api.Delivery>("notification://delivery", (d) => {
        useWorkspace.setState({ failedDelivery: d.ok ? null : d });
      }),
      api.on<Record<string, string | null>>("pane://codex-sessions", (found) => store().noteCodexSessions(found)),
      api.on<{ paneId: string; title: string; body: string }>("pane://notification", (p) => {
        // Always shown in Tervin's own notice rail, under Tervin's own words so the
        // program's text never reads as Tervin's. A macOS banner is the host's decision,
        // on the person's own switch (`macos::notify::program`).
        const text = [p.title, p.body].filter(Boolean).join(": ");
        store().pushNotice(
          text
            ? t("app.notice.programNotification", { text })
            : t("app.notice.programNotificationEmpty"),
        );
        // Marked the way a bell is, so it is still there to find once the notice has
        // gone. The wire id is the backend session's, not the store's pane id.
        const paneId = paneIdForBackendPane(p.paneId);
        if (paneId) store().markPaneBell(paneId);
      }),
      // A program's banner was clicked. The host has already brought the window
      // forward; the keyboard goes to the pane it came from, as ⌥⌘U would take it there.
      // Nothing happens for a session no open pane holds any more.
      api.on<{ paneId: string }>(api.PANE_FOCUS_REQUEST_EVENT, (p) => {
        const paneId = paneIdForBackendPane(p.paneId);
        if (!paneId) return;
        store().setActivePane(paneId);
        store().setSurface("terminal");
      }),
      // Spec 050: an item in the menu bar extra that is one of the window's own actions.
      // The host has brought the window forward and sends only ids from its own list;
      // `runAction` is the function a keystroke reaches, with the pane a keystroke would
      // name.
      api.on<{ action: string }>(api.MENU_ACTION_EVENT, (p) => {
        const s = store();
        runAction(p.action, s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null);
      }),
      // Spec 017: a command's checkpoint, one that could not be taken before a prompt with no
      // answer to say so in, and a Thread whose checkpoints went with its copy of the repo.
      api.on<api.BlockCheckpoint>("block://checkpoint", (checkpoint) => store().noteCheckpoint(checkpoint)),
      api.on<string>("checkpoint://refused", (why) => store().pushNotice(why)),
      api.on<string>("browser-profile://said", (why) => store().pushNotice(why)),
      // #976: its pane is in another window, which marks its own tab.
      api.on<string>("pane://password-elsewhere", (said) => store().pushNotice(said)),
      api.on<string>(api.NOTICE_SOUND_FALLBACK_EVENT, (said) => store().pushNotice(said)),
      api.on<string>("checkpoint://forgotten", (threadId) => store().dropCheckpoints(threadId)),
      api.on<string>(api.SLEEPY_MODE_NOTICE_EVENT, (why) => store().pushNotice(why)),
      // Spec 050: Mark Program Notifications Read in the menu bar extra.
      api.on<void>(api.ATTENTION_CLEARED_EVENT, () => store().clearPaneBells()),
      // A Stop from the menu bar extra: the registry's answer, as after the Deck's own (#358).
      api.on<{ threadId: string }>(api.THREAD_STOPPED_EVENT, (p) => {
        void store().refreshThreadInfo(p.threadId);
      }),
      // A trigger matched a line of output, and the three things that can follow. All
      // of `lib/triggers.ts`, called and not awaited: this handler runs at the rate a
      // pane produces output and must not fall behind it.
      //
      // Nothing here writes into a pane and nothing here sends anything. The first says
      // so in the rail, for a trigger that asked to and no other; the second waits for
      // the command the match happened in to reach a prompt and then puts the trigger's
      // command to Tervin Rules, which may refuse it, ask about it, or allow it; the
      // third waits for the same event for the output it attaches, which does not exist
      // until that command ends. `lib/triggers.ts` carries the argument for each, and a
      // trigger asking for none of them returns from all three having done nothing.
      api.on<api.TriggerFired>(api.TRIGGER_FIRED_EVENT, (fired) => {
        // First, and for every match whatever the trigger asked for: a trigger that only
        // notes the match on a Block still matched, and the Tasks surface's claim is that
        // it says when a trigger last did — not when one last ran something.
        recordTriggerFire(fired, triggerFirePorts);
        reportTriggerMatch(fired, triggerNoticePorts);
        runTriggerCommands(fired, triggerPorts);
        startTriggerThreads(fired, triggerThreadPorts);
      }),
      // One fixed sentence, and no number in it. The cap is reached by a trigger
      // matching thousands of lines a second, so a notice naming the count would be a
      // new sentence per chunk and the rail would carry the flood instead of the pane.
      api.on<api.TriggersSuppressed>(api.TRIGGERS_SUPPRESSED_EVENT, () => {
        store().pushNotice(t("app.trigger.suppressed"));
      }),
      // The OS light/dark setting moved. Tauri's own event rather than one of Tervin's,
      // emitted per window from the platform's appearance notification — and it only
      // arrives because `tauri.conf.json` no longer pins the window's theme, which
      // forced it and left this feed permanently silent.
      //
      // The payload is checked rather than cast. It is a bare string from outside this
      // codebase, and a value neither branch recognises must leave the last observation
      // standing: dropping it is the honest outcome, where guessing "light" would
      // repaint a workspace on the strength of something Tervin could not read.
      api.on<string>(api.THEME_CHANGED_EVENT, (theme) => {
        if (theme === "light" || theme === "dark") store().observeSystemAppearance(theme);
      }),
      // Named by Block id rather than by pane, which is why this one can live here: the
      // running registry is keyed the same way, so no pane-id translation is needed.
      // The row moves from the live list to the queried one on the same event.
      api.on<api.BlockSummary>("block://finished", (block) => {
        // The status travels with the id because the tab this finished in may not be the
        // one on screen, and then the marker left behind is the only thing saying how the
        // command went until someone goes back to look at it.
        store().noteBlockFinished(block.id, block.status);
        void store().refreshBlocks();
        void store().refreshGit();
      }),
      api.on<{ id: number }>("clipboard://read-ended", ({ id }) =>
        useWorkspace.setState((s) => ({
          clipboardReads: s.clipboardReads.filter((r) => r.question !== id),
        })),
      ),
      // `pane://cwd` is deliberately not here. It names a pane by the id the *backend*
      // generated in `pty_spawn`, which is not the id the store keys panes by, so a
      // lookup from here finds nothing and quietly does nothing — the pane's directory
      // never moved. `TerminalPane` holds both ids and subscribes there instead.
      // `clipboard://requested`, `read-asked` and `read-refused` are deliberately not here
      // either, and for the same reason as `pane://cwd`: each names a pane by the
      // backend's id. They used to land here as a notice saying Tervin "did not allow it
      // automatically", with nothing anywhere that could allow it — a question with no
      // answer. `TerminalPane` subscribes to them now and the rail asks properly.
    ];
    return () => subs.forEach((sub) => void sub.then((un) => un()));
  }, []);

  // The layout is saved whenever it changes, and once more as the window closes.
  //
  // Debounced rather than written per change: dragging a divider rewrites the tree
  // continuously, and a database write per frame would be felt. Only the structure is
  // watched, so ordinary terminal output never triggers a save.
  const layoutKey = useWorkspace((st) =>
    JSON.stringify([
      st.activeTabId,
      st.spaces,
      st.fronts,
      // `titlePinned` is watched as well as `title`: dropping a pin leaves the title
      // string untouched, so without it the one change that matters would not be saved.
      st.tabs.map((t) => [
        t.id,
        t.title,
        t.titlePinned,
        t.root && serialisePaneTree(t.root),
        t.activePaneId,
        t.colour,
        t.group,
        t.groupCollapsed,
        t.pinned,
        t.space,
        t.aside,
        t.muted,
      ]),
      Object.values(st.panes).map((p) => [p.id, p.cwd, p.program, p.content, p.codexSession]),
    ]),
  );
  const restoreEnabled = useWorkspace((st) => st.appearance.restoreSession);
  useWindowFiles();

  useEffect(() => {
    const handle = setTimeout(() => {
      void useWorkspace.getState().saveSession(serialisePane);
    }, 1200);
    return () => clearTimeout(handle);
  }, [layoutKey, restoreEnabled]);

  // The output itself, saved while it flows (spec 055, US2). A layout save and a close are
  // the only other writers, and a kernel panic or a power cut delivers neither, so without
  // this a restart brings back the screen from the last split or `cd`. Only the panes with
  // output no checkpoint has saved are saved; see `checkpointSerialiser`.
  useEffect(() => {
    if (!restoreEnabled) return;
    const handle = setInterval(() => {
      const due = checkpointSerialiser();
      if (due) void useWorkspace.getState().saveSession(due.serialise, due.saved);
    }, CHECKPOINT_MS);
    return () => clearInterval(handle);
  }, [restoreEnabled]);

  useEffect(() => {
    // The debounce above can still be pending when the window goes away, so the last
    // change is flushed here too. `pagehide` fires for a closing window where
    // `beforeunload` is unreliable inside a webview.
    //
    // Three listeners rather than two, and the third is not redundant: on macOS the
    // close button hides the window instead of destroying it, which fires neither of the
    // other two. Without `window://hidden` the one gesture people use to put an
    // application away would be the one that stopped saving their layout — a regression
    // with no error and no symptom until the next launch came back wrong.
    const flush = () => void useWorkspace.getState().saveSession(serialisePane);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    const hidden = api.on<void>(api.WINDOW_HIDDEN_EVENT, flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      void hidden.then((release) => release());
    };
  }, []);

  /**
   * Re-read the repository when the window comes back.
   *
   * The chrome's branch and its count of changes were refreshed at startup, on
   * `block://finished`, and from the Git panel, and nothing else. Every one of those is
   * a command that ran *in Tervin*, so a repository that moved any other way left the
   * top bar and the status rail asserting a branch the user was no longer on: switch to
   * `main` in another terminal, come back, and the chrome still names the branch you
   * left and the changes it had. It is a wrong answer rather than a missing one, which
   * is the kind this product is least allowed to give.
   *
   * Focus is the signal because it is the moment the claim starts being read again. Both
   * listeners are needed and neither is the other: `focus` is the window regaining the
   * keyboard, `visibilitychange` is it being unhidden, and on macOS the close button
   * hides a window rather than destroying it, so coming back from that fires only the
   * second. Moving between panes does not fire either, which is why no throttle is
   * needed here: `focusin` is the event that goes off inside the window, and this is
   * deliberately not that.
   *
   * What this still does not catch is the repository moving while the window is in front
   * of you, which is an agent running `git checkout` in a pane it did not open a Block
   * for. Watching `.git/HEAD` is the answer to that one and is not this change.
   */
  useEffect(() => {
    const reread = () => void useWorkspace.getState().refreshGit();
    const onVisible = () => {
      if (document.visibilityState === "visible") reread();
    };
    window.addEventListener("focus", reread);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", reread);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Rebuilt when the user's overrides or authored bindings change and not otherwise.
  // `keymapFor` caches on the pair themselves, so the palette and the reference sheet
  // resolve against this same instance; the memo is what keeps this component from
  // serialising them on every render, and `App` renders on every store change.
  const keymap = useMemo(
    () =>
      keymapInForce({
        keybindings: s.keybindings,
        customKeybindings: s.customKeybindings,
        ghostty: s.ghostty,
        appearance: { tmuxKeys: s.appearance.tmuxKeys, commandField: s.appearance.commandField },
      }),
    [s.keybindings, s.customKeybindings, s.ghostty, s.appearance.tmuxKeys, s.appearance.commandField],
  );

  // Set by a denial from the keyboard and cleared by the next fresh press: while Cmd+. is held,
  // its repeats must not deny the request drawn next, nor interrupt the agent once none is.
  const denyHeld = useRef(false);

  // The keystrokes of the pending prefix, for the program where the sequence comes to nothing (#1004).
  const heldKeys = useRef<KeyboardEvent[]>([]);
  const givingBack = useRef(false);

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (givingBack.current) return;
      const store = useWorkspace.getState();
      // A modifier pressed again between repeats is not a fresh press of the chord.
      if (!e.repeat && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) denyHeld.current = false;
      else if (e.repeat && denyHeld.current) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // A chord being recorded in Settings is a name, not an instruction. Nothing here
      // may answer it: Settings is an overlay, `resolve` falls back to the global
      // bindings from any context, and ⌘T pressed to *say* ⌘T would open a pane
      // instead of being recorded. Escape is declined too, so it cancels the recording
      // rather than closing the panel out from under it — Settings → Keyboard reads
      // both, in the binding editor or in the global hotkey field, and nothing outside
      // that section sets this.
      //
      // Deliberately no `preventDefault` here: this handler is declining the key, and
      // consuming it as well would stop the recorder from ever seeing it.
      if (store.recordingBinding !== null) return;

      // Before everything Escape closes: what it means while the microphone is on is the microphone.
      if (dictationKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Tab stays inside the dialog that claims to be modal.
      //
      // Here rather than in each dialog, and here rather than in the keymap. `aria-modal`
      // is written on twenty elements in this product and one of them — the approval
      // sheet — used to be the only one that kept the promise; the other nineteen told a
      // screen reader the workspace behind was inert while Tab walked into it. One
      // handler on `window` in capture is the same shape `overlayOpen` already has for
      // the terminal: a single guard, so a dialog added later inherits the behaviour
      // instead of having to remember it. Not the keymap because Tab is not a binding —
      // it is the browser's own movement, and what this does is bound where it may go.
      //
      // Above the vi-mode branch, because a dialog is over the pane that mode belongs to:
      // a scrollback search open behind Settings must not take a Tab pressed at Settings.
      if (containTab(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // A pane in vi-mode scrollback answers its own keys, and answers them first.
      //
      // Before the keymap rather than through it, because the mode's keys are bare —
      // `j`, `y`, `/` — and `reservedByTerminal` refuses a bare chord in every scope by
      // design. `lib/scrollback.ts` has the full argument. What matters here is the
      // contract: this returns false for everything it does not claim, including every
      // modified chord and every key while the mode is off, so ⌘K, ⌘1 and the terminal
      // all still get theirs. Window plus capture is the earliest listener in the app,
      // which is what stops a bare `j` reaching xterm's helper textarea; it decides for
      // itself whether the keystroke belongs to a pane, so that question has one answer
      // rather than one here and another there.
      const tab = store.tabs.find((t) => t.id === store.activeTabId);
      const pane = tab?.activePaneId ?? null;
      if (pane && (scrollbackKey(pane, e) || hintKey(pane, e))) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // The same function the hint bar asks about `document.activeElement`, so a bar
      // that says ⌘K clears the terminal is looking at the context this key will
      // actually resolve in.
      const context = keyContextFor(e.target as Element | null, store);

      // The next key of a sequence, when the keys before it are pending. They were consumed
      // on the possibility of a sequence; this key completes one, goes on with a longer
      // one, or settles that there is none.
      const pending = store.pendingKeyPrefix;
      if (pending !== null) {
        // A modifier alone is the prefix still being held down, not the next chord:
        // ⌘K then ⌘B arrives as `k`, `Meta`, `b` when the hand re-presses Command
        // between them, and spending the prefix on the `Meta` would break every
        // sequence typed at normal speed.
        if (/^(Shift|Control|Alt|Meta|CapsLock)/.test(e.code)) return;
        // And the prefix chord *held* is the same press too. Past the OS repeat delay
        // — about 400 ms, which a deliberate press reaches — the key repeats, and each
        // repeat is a keydown with the same code. Read as a second chord it settles the
        // sequence against itself: the prefix is dropped, nothing completes, and the `x`
        // the user goes on to press fires no binding. The repeat then falls through
        // unconsumed as well, so a ctrl-based prefix types real control bytes into the
        // shell — keystrokes the first press was consumed on the promise of. Consumed
        // rather than merely ignored for that second reason: the press this belongs to
        // already called `preventDefault`, and half a press cannot reach the program.
        const held = parseChord(pending.split(" ").at(-1)!);
        if (e.repeat && held && matchesChord(e, held)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const before = heldKeys.current;
        heldKeys.current = [];
        store.setPendingKeyPrefix(null);
        // Bare Escape is the deliberate way out, so it is consumed rather than sent
        // on: a cancel that also reached the program would type an Escape nobody
        // meant. Modified Escape chords are still real second chords.
        if (e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const completed = keymap.resolveWithPrefix(pending, e, context);
        // A denial is one fresh press on the request in view, never the end of a sequence
        // begun while another request was drawn.
        const denial = completed && (completed.action ?? completed.id) === "approval.deny";
        // Consumed rather than passed on: Return reaching a focused Allow button would
        // turn a chord meant to refuse into an approval.
        if (denial || (completed && dispatchBinding(completed, pane))) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const longer = completed ? null : keymap.prefixFor(e, context, pending);
        if (longer !== null) {
          heldKeys.current = [...before, e];
          store.setPendingKeyPrefix(longer);
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        // A key that completes no sequence falls through to the program — the
        // load-bearing invariant, kept on every key of it, so the ones held go first — and
        // is deliberately not re-offered to `resolveBinding`: a broken sequence
        // aborting into some other action would fire a binding nobody meant to press.
        givingBack.current = true;
        try {
          giveBack(e.target, pane ? paneTerminal(pane) : null, before);
        } finally {
          givingBack.current = false;
        }
        return;
      }

      // Copy and paste are among the chords this answers `null` for: they are the
      // platform's, and `keymap.ts` says why. There were two special cases here for
      // them, which resolved a binding and then declined to act on it — a longer way of
      // arriving where an unbound chord already arrives.
      const hit = keymap.resolveBinding(e, context);
      if (hit) {
        // A denial takes a fresh press: a key held since before the request arrived, or
        // since the one before it was denied, refuses nothing.
        // And a held Dictate would open and close the microphone for as long as it is held.
        if (["approval.deny", "dictation.toggle"].includes(hit.action ?? hit.id) && e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        // Escape in the file editor is Vim's while Vim has a mode or a command to leave.
        const bare = e.key === "Escape" && !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
        if (bare && (hit.action ?? hit.id) === "overlay.close" && vimTakesEscape(e.target)) return;
        // Only a handled action consumes the key. Anything else falls through to
        // the program in the pane, which is what keeps vim and emacs usable.
        if (dispatchBinding(hit, pane)) {
          if ((hit.action ?? hit.id) === "approval.deny") denyHeld.current = true;
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      // No lone binding answered; a sequence may begin here. The chord is consumed on
      // that possibility — `Keymap.conflicts` reports a prefix that a lone chord
      // shadows for exactly this reason — and the rail shows the held prefix, so the
      // wait is never a silent half-second (`scrollback.ts` makes the same promise
      // about its pending `g`).
      const prefix = keymap.prefixFor(e, context);
      if (prefix !== null) {
        heldKeys.current = [e];
        store.setPendingKeyPrefix(prefix);
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [keymap],
  );

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [onKeyDown]);

  const waiting = threadsNeedingUser(s);

  // The Dock badge, from the number the chip beside it is drawn from.
  //
  // Pushed rather than recounted on the host side, and that is the whole design of the
  // feature: "the badge matches the Deck" is true by construction when there is one
  // derivation, and would be true-for-now if Rust counted the same states a second time.
  // Keyed on the length alone — the list identity moves on every event a waiting Thread
  // emits, and the Dock does not need to hear that a plan gained a step.
  //
  // Best-effort. The call fails when the host cannot reach the window, which is a window
  // on its way out; there is no interface left to report it on, and the Dock tile goes
  // with the process a moment later.
  useEffect(() => {
    void api.dockBadgeSet(waiting.length).catch(() => {});
  }, [waiting.length]);

  // Where each pane sits, for the line a program's banner starts with. Sent from here rather
  // than with each spawn and attach, because a pane also moves: a place told once is wrong
  // after the first drag. Best-effort for the reason above, and a pane the host has not been
  // told of is "a pane".
  const places = JSON.stringify(panePlaces(s));
  useEffect(() => {
    void api.panePlacesSet(JSON.parse(places) as api.PanePlace[]).catch(() => {});
  }, [places]);
  useNoticeMuteReads();
  useProjectExtras();

  // Which pane the keyboard is in, for the host: an agent paused there goes on (#1006).
  const lookedAt = paneLookedAt(s);
  useEffect(() => {
    const tell = () =>
      void api.paneLookedAt(document.hasFocus() ? lookedAt : null).catch(() => {});
    tell();
    window.addEventListener("focus", tell);
    window.addEventListener("blur", tell);
    return () => {
      window.removeEventListener("focus", tell);
      window.removeEventListener("blur", tell);
    };
  }, [lookedAt]);

  return (
    <>
      <Shell keymap={keymap}>
        {/* Hidden, never unmounted. Every other surface is conditional; this one cannot
            be, because unmounting a `TerminalPane` closes its PTY — so looking at
            History used to kill the command you went there to read about. A command
            that dies when you look away is not a background command. */}
        <div
          style={{
            display: s.surface === "terminal" ? "flex" : "none",
            flex: 1,
            minWidth: 0,
            minHeight: 0,
          }}
        >
          <TerminalSurface visible={s.surface === "terminal"} />
        </div>
        {/*
          One boundary for the whole switch, and it draws nothing while a chunk is in
          flight.

          `null` rather than a spinner, and that is the honesty rule rather than a taste:
          a spinner is a claim that the wait has a duration worth watching, and nobody has
          measured this one. A blank surface for one frame, once per surface per launch,
          is an absence stated as an absence. It is also the only rendering that cannot be
          wrong about how long it will last.

          The Terminal is deliberately *above* this rather than inside it, and what that is
          worth was measured rather than assumed. React does not leave a suspended
          boundary's existing children on screen: on 19.2.8, in jsdom, it writes
          `display: none` on them and draws the fallback beside them. It does **not** run
          their effect cleanups, which is the half that matters most here, so a
          `TerminalPane` inside this boundary would keep its PTY. What it would lose is the
          screen. Every pane in the window would go blank for as long as the first fetch of
          whichever surface somebody opened, and xterm would spend that time measuring a box
          with no size. A well that disappears while you read the Ledger is not a well you
          can leave a build running in, so the one surface that is never unmounted is a
          sibling of the boundary. Two tests hold this, and they hold different halves:
          `a_suspended_boundary_hides_its_siblings_and_keeps_their_effects` in
          `app.codesplit.dom.test.tsx` is where the paragraph above was read off React, and
          `app.codesplit.test.ts` holds the arrangement in this file.
        */}
        <Suspense fallback={null}>
          {/* The one built surface in this switch that is not lazy. It is inside
              the boundary rather than beside it because it is conditional like the rest:
              what the Terminal's exception is about is a surface that is never unmounted,
              and Board is unmounted the moment somebody leaves it. */}
          {s.surface === "board" && <BoardSurface />}
          {s.surface === "agents" && <AgentsSurface />}
          {s.surface === "review" && <ReviewWithRepository />}
          {s.surface === "diagnostics" && <DiagnosticsSurface />}
          {/* Commands, runs and decisions. Runs and the Ledger were surfaces of their own
              until spec 048 and are views of this one, each fetched when its tab opens. */}
          {s.surface === "history" && <HistorySurface />}
          {s.surface === "graph" && <GraphSurface />}
          {s.surface === "usage" && <UsageSurface />}
          {s.surface === "settings" && <SettingsSurface />}
          {/* The pinned Agents panel, at the Terminal's right. Inside the boundary because it
              is lazy and conditional; on the Terminal surface nothing else in here is drawn,
              so its first fetch hides nothing. */}
          {s.surface === "terminal" && s.agentsPanelPinned && !s.agentsPanelForceClosed && (
            <PinnedAgents />
          )}
        </Suspense>

        {/*
          Zone 4, a sibling of the surface rather than something inside it: it is beside
          whatever is on screen, not part of it, and every surface keeps its own layout.

          `inspectorVisible` decides, not `inspectorOpen`, and it reads two things this
          column cannot decide for itself: the Agents surface, where the inspector would
          be the same Thread twice, and `inspectorMinWidth` above, the width below which
          drawing both takes the well under 80 columns. `⌘B` says which of the two is in
          the way rather than moving a column nobody would see move.
        */}
        {inspectorVisible(s) && <ContextInspector />}
      </Shell>

      {/* The overlays, drawn after the frame rather than inside it. Every one of them is
          `position: fixed` over the whole window, so none is a row of the shell's grid and
          none may be: an overlay that took a track would push the surface up by its own
          height at the moment it opened. */}
      {s.paletteOpen && (
        <CommandPalette onNewPane={() => useWorkspace.getState().addPane(makePane())} />
      )}
      {/* An overlay rather than a sixth surface. The nav and `Surface` are spec 15's
          five zones; searching is something you do over the workspace and leave, like
          the palette beside it, and it puts you back where you were. */}
      {s.universalSearchOpen && <UniversalSearch />}
      {s.connectionsOpen && <ConnectionsOverlay />}
      {s.savedCommandsOpen && <SavedCommands />}
      {s.savedPromptsOpen && <SavedPrompts />}
      {s.webPageOpen && <WebPage />}
      {s.keptSignIns && <KeptSignIns {...s.keptSignIns} />}
      {s.hostText && <HostText shown={s.hostText} />}
      {s.workspaceDirOpen && <WorkspaceDirectory />}
      {s.workflowsOpen && <Workflows />}
      {s.notebooksOpen && <Notebook />}
      {s.markdownFile !== null && <MarkdownView />}
      {s.commandHistoryOpen && <CommandHistory />}
      {s.describeCommandOpen && <DescribeCommand />}
      {s.commandFile && (
        <CommandFileSheet
          file={s.commandFile}
          openTab={(cwd) => {
            const store = useWorkspace.getState();
            store.setSurface("terminal");
            store.addTab();
            const pane = makePane(cwd);
            store.addPane(pane);
            return pane.id;
          }}
        />
      )}
      {s.tabTemplate && <TabTemplates key={s.tabTemplate.id} template={s.tabTemplate} />}
      {s.pasteHistoryOpen && <PasteHistory />}
      {s.directoryJumpOpen && <DirectoryJump />}
      {s.completionMenu && <CompletionMenu subject={s.completionMenu} />}
      {s.referenceOpen && <KeyReference />}
      {s.welcomeOpen && <Welcome />}
      {/* Derived, so that a request the user moved into the inspector cannot end up
          with two renderings on screen or none at all. */}
      {approvalSheetOpen(s) && (
        <OncePagesAway>
          <ApprovalSheet />
        </OncePagesAway>
      )}
      {/* Spec 041: an MCP server's question an agent's host relayed; never the approval sheet. */}
      <ThreadForms />
      {s.pendingClose && (
        <OncePagesAway>
          <CloseDialog pending={s.pendingClose} />
        </OncePagesAway>
      )}
      <CopyCovered />
    </>
  );
}

/**
 * A control's tooltip, naming the chord that runs it.
 *
 * Every chord Tervin displays is looked up by action id, never written out beside the
 * control: a literal keeps its shape after the binding moves, and the hint then names
 * a key that does something else. There was one of those here — Zoom pane offered
 * ⇧⌘Z while `pane.zoom` was bound to ⇧⌘↵ — and settings can now move any of them.
 *
 * `keysFor` returns null for an action left unbound and for one that has left
 * `DEFAULT_BINDINGS`, and the label then stands alone. Nothing rather than a stale
 * chord: the control still works, and there is no key to press.
 */
export function withChord(keymap: Keymap, label: string, action: string): string {
  const keys = keymap.keysFor(action);
  return keys ? `${label} · ${keys}` : label;
}

/**
 * The question asked before a tab takes its panes with it.
 *
 * Two sections, because the two facts are not the same kind of fact and merging them
 * would make one of them a lie. What was seen running is named exactly — the command
 * text, as recorded — and what could not be seen is described as not having been seen,
 * in the pane's own words about why. Neither is a claim that a process exists right now:
 * Tervin has no process table, only the command starts a shell told it about.
 */
function CloseDialog({ pending }: { pending: PendingClose }) {
  const masked = useMasked();
  const s = useWorkspace();
  const dismiss = () => s.setPendingClose(null);
  const closing = pending.tabIds ?? [pending.tabId];
  const talks = pending.paneId
    ? 0
    : s.tabs.filter((tab) => closing.includes(tab.id)).flatMap(panesIn).filter((id) => conversationOf(s.panes[id]?.content)).length;
  const inTmux = pending.paneId
    ? followed(s, pending.paneId)
    : s.tabs.some((tab) => closing.includes(tab.id) && followed(s, tab.activePaneId));

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={t("app.tabClose.label")}
      onClick={dismiss}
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
          <strong className="text-[16px] font-semibold tracking-[-0.01em]">
            {pending.replaceWith
              ? t("app.replaceWith", { title: masked(pending.title), name: pending.replaceWith.config.name })
              : t("app.closeTitle", { title: masked(pending.title) })}
          </strong>
        </div>

        <div style={{ padding: "16px", overflow: "auto" }}>
          {talks > 0 && (
            <p className="text-[12px] text-muted-foreground" style={{ margin: "0 0 12px", textWrap: "pretty" }}>
              {t("app.tabClose.conversation", { n: talks })}
            </p>
          )}
          {/* A replacement ends every shell in the tab, so each is named before anything
              running in them is (spec 051, US7 AS4). */}
          {pending.replaceWith && (
            <p className="text-[12px] text-muted-foreground" style={{ margin: "0 0 12px", textWrap: "pretty" }}>
              {t("app.shellsEnd", { n: pending.replaceWith.shells.length, shells: masked(pending.replaceWith.shells.join(", ")) })}
            </p>
          )}
          {pending.running.length > 0 && (
            <>
              <p className="text-[12px] text-muted-foreground" style={{ margin: 0, textWrap: "pretty" }}>
                {t("app.tabClose.running", { n: pending.running.length })}
              </p>
              <pre
                className="font-mono cursor-text select-text"
                style={{
                  margin: "12px 0 0",
                  padding: "10px",
                  background: "var(--background)",
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  maxHeight: 180,
                  overflow: "auto",
                  fontSize: "var(--font-mono-size)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {masked(pending.running.join("\n"))}
              </pre>
            </>
          )}

          {pending.unobserved.length > 0 && (
            <>
              <p
                className="text-[12px] text-muted-foreground"
                style={{
                  margin: pending.running.length > 0 ? "12px 0 0" : 0,
                  textWrap: "pretty",
                }}
              >
                {/* The claim, and then the panes' own sentences under it rather than a
                    paraphrase of them here. "A pane here runs a shell Tervin has no hook
                    for" was this dialog guessing at the reason a beat before the reasons
                    themselves were listed — and it guessed one of them, while the list
                    below is written per pane by whatever actually found out. */}
                {t("app.tabClose.unobserved", { n: pending.tabIds?.length ?? 1 })}
              </p>
              {pending.unobserved.map((reason) => (
                <p
                  key={reason}
                  className="text-[12px] text-muted-foreground"
                  style={{ margin: "8px 0 0", textWrap: "pretty" }}
                >
                  {reason}
                </p>
              ))}
            </>
          )}
        </div>

        <div
          className="flex min-w-0 items-center gap-2"
          style={{
            padding: "12px 16px",
            borderTop: "1px solid var(--border)",
          }}
        >
          <span className="min-h-0 min-w-0 flex-1 text-[12px] text-muted-foreground">{t(inTmux ? "app.tabClose.endsInTmux" : "app.tabClose.ends")}</span>
          {/* Focus starts on Cancel, as it does for a path outside the project: the
              dialog is here because closing may cost something, and the answer that
              costs it must not be one Return away. */}
          <Button variant="outline" onClick={dismiss} autoFocus>{t("app.cancel")}</Button>
          <Button
            variant="destructive"
            data-testid="close-confirm"
            onClick={() => {
              // Answered once, whenever tmux gets to it.
              dismiss();
              const now = useWorkspace.getState().tabs.filter((tab) => closing.includes(tab.id)).flatMap(panesIn);
              if (pending.panes && now.join() !== pending.panes.join()) {
                return pending.replaceWith
                  ? requestReplaceTab(pending.replaceWith.config)
                  : requestCloseTabs(closing, pending.after);
              }
              if (pending.scope === "pane" && pending.paneId) {
                s.rememberClosed("pane", pending.paneId, serialisePane);
                endPane(useWorkspace, pending.paneId);
                return pending.after?.();
              }
              // The layout first, so the window is never left with no tab in between.
              if (pending.replaceWith) s.openLayout(pending.replaceWith.config);
              for (const id of closing) {
                s.rememberClosed("tab", id, serialisePane);
                endTab(useWorkspace, id);
              }
              pending.after?.();
            }}
          >
            {pending.scope === "pane" ? t("app.closePane") : pending.replaceWith ? t("app.replaceTab") : t("app.tabClose.confirm", { n: pending.tabIds?.length ?? 1 })}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- surfaces

/**
 * The file explorer's column, with a draggable edge.
 *
 * Width is persisted with the same value the two-column surfaces use, so the layout
 * does not jump when switching between them.
 *
 * `where` is passed straight through to `FileExplorer` and is not a style: the terminal
 * surface is never unmounted — doing so closes its shells — so with the explorer on and
 * Agents in front, **both** columns are in the document at once. A shared `data-testid`
 * would make every query for one of them ambiguous, and a test that silently picked the
 * hidden column would be a test about nothing.
 */
export function ExplorerColumn({ where }: { where: ExplorerSurface }) {
  const s = useWorkspace();
  const width = Math.max(180, Math.min(s.listColumnWidth, 520));
  const onLeft = s.appearance.explorerSide === "left";

  // On the left the column runs from the row's leading edge to the handle, so the edge's
  // position *is* the width; on the right it runs from the handle to the trailing edge,
  // so the width is what is left of the row.
  const handle = (
    <ColumnHandle
      onMove={(position, extent) => s.setListColumnWidth(onLeft ? position : extent - position)}
      onNudge={(delta) => s.setListColumnWidth(width + (onLeft ? delta : -delta))}
    />
  );

  return (
    <>
      {!onLeft && handle}
      <div
        data-testid={where === "agents" ? "explorer-column-agents" : "explorer-column"}
        style={{
          width,
          flex: "none",
          minHeight: 0,
          display: "flex",
          borderRight: onLeft ? "1px solid var(--border)" : undefined,
          borderLeft: onLeft ? undefined : "1px solid var(--border)",
        }}
      >
        <HostProject view="files">
          <FileExplorer where={where} />
        </HostProject>
      </div>
      {onLeft && handle}
    </>
  );
}

/**
 * The Review surface, with the repository beside it when asked for: what the repository
 * looks like, then what changed.
 *
 * `GitPanel` reports branch, upstream divergence, and any operation in progress. A rebase
 * or merge changes what a commit means, so it belongs beside the diff rather than behind
 * it. It had been written and left unreachable, which a reachability test caught.
 *
 * **`ReviewWithRepository` and not `ReviewSurface`, which is what it was called.** The
 * import above was `ReviewSurface as ReviewChangesSurface` so that the surface and this
 * wrapper could both be spelled the same way in one file, which meant the name a reader
 * met here was whichever of the two they happened to look at first. The surface keeps its
 * own name and the wrapper says what it wraps.
 */
function ReviewWithRepository() {
  const s = useWorkspace();
  // The design draws the change sets beside the sidebar; the repository is the palette's
  // "Show the repository beside Review", as the Terminal surface's columns are.
  if (!s.repositoryColumnOpen) return <ReviewSurface />;
  return (
    <TwoColumn
      leftWidth={s.listColumnWidth}
      onResize={s.setListColumnWidth}
      left={
        <div className="flex min-w-0 flex-col" style={{ minHeight: 0, width: "100%" }}>
          <div className="flex h-[38px] min-w-0 flex-none items-center gap-2.5 border-b border-border px-[13px]">
            <span className="text-xs font-medium text-muted-foreground">{t("app.repository")}</span>
          </div>
          <div className="min-h-0 min-w-0 flex-1" style={{ overflow: "auto", minHeight: 0 }}>
            <HostProject view="changes">
              <GitPanel />
            </HostProject>
          </div>
        </div>
      }
      right={<ReviewSurface />}
    />
  );
}

/**
 * Connections as an overlay rather than a surface.
 *
 * Opening a connection is a one-shot action — pick a host, get a pane — not somewhere you
 * stay. A sixth tab for it would spend permanent space on something used occasionally.
 */
function ConnectionsOverlay() {
  const s = useWorkspace();
  const ref = useRef<HTMLDivElement | null>(null);

  // Takes the keyboard, so nothing typed here reaches the shell underneath.
  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <div
      ref={ref}
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={t("app.connections")}
      tabIndex={-1}
      onClick={() => s.setConnections(false)}
      style={{ display: "grid", placeItems: "center", padding: "13px", zIndex: 150 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface flex min-w-0 flex-col"
        style={{ width: "min(760px, 96vw)", height: "min(600px, 88vh)" }}
      >
        {/* `tv` for the hairline: without it the panel's rules were drawn in full ink. */}
        <div className="tv min-h-0 min-w-0 flex-1" style={{ minHeight: 0, overflow: "auto" }}>
          <ConnectionsPanel />
        </div>
        <div
          className="flex min-w-0 items-center gap-2"
          style={{
            flex: "none",
            padding: "6px 8px",
            borderTop: "1px solid var(--border)",
          }}
        >
          <div className="min-h-0 min-w-0 flex-1" />
          <Button variant="outline" onClick={() => s.setConnections(false)}>{t("app.close")}</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Agents: the file tree beside the surface, and the surface.
 *
 * The zones are `surfaces/agents/AgentsSurface.tsx` now: the header, the inbox of held
 * decisions, the table of agents or one Thread's timeline in its place, Tervin's own
 * background work, and one composer under whichever of the two middle zones is drawn.
 *
 * What is left here is the one thing that belongs to the window rather than to the
 * surface. `explorerVisible` and `explorerSide` are answers to "do I want a file tree, and
 * which side" rather than to "on which surface", and the shortcut means the same thing
 * wherever it is pressed, so the terminal and the agents read one preference. The tree
 * belongs on this surface for what a click on a file does: it opens the file, so a reader
 * following an agent's diff no longer has to leave the agents to look at what changed.
 */
function AgentsSurface() {
  const s = useWorkspace();
  const body = <AgentsView />;

  if (!s.appearance.explorerVisible) return body;

  // A second flag for this surface would be a second thing to find in Settings and a
  // second state to be wrong about, which is the argument written above.
  return (
    <div className="flex min-h-0 min-w-0 flex-1 items-center gap-2" style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}>
      {s.appearance.explorerSide === "left" ? (
        <>
          <ExplorerColumn where="agents" />
          {body}
        </>
      ) : (
        <>
          {body}
          <ExplorerColumn where="agents" />
        </>
      )}
    </div>
  );
}

/**
 * Two columns with a draggable divider.
 *
 * **It collapsed to one below 860px and that branch is gone with the threshold.** The
 * supporting column hid entirely and returned via a button, on the argument that squeezing
 * produces two columns that are both too small to use, which was right, and which the
 * window config now settles instead: the narrowest window the product permits is 1280, so
 * the collapse could not be entered by anything. `listLabel` went with it, because the
 * button it named was its only reader: a prop nothing draws is the same dead weight one
 * level down.
 */
export function TwoColumn({
  left,
  right,
  leftWidth,
  onResize,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  leftWidth: number;
  onResize: (width: number) => void;
}) {
  return (
    <div
      className="min-h-0 min-w-0 flex-1"
      style={{ display: "flex", alignItems: "stretch", minWidth: 0, minHeight: 0 }}
    >
      <div
        style={{
          width: leftWidth,
          minWidth: 220,
          maxWidth: "45%",
          flex: "none",
          minHeight: 0,
          display: "flex",
        }}
      >
        {left}
      </div>
      <ColumnHandle onMove={(position) => onResize(position)} onNudge={(delta) => onResize(leftWidth + delta)} />
      <div className="min-h-0 min-w-0 flex-1" style={{ minWidth: 0, minHeight: 0, display: "flex" }}>
        {right}
      </div>
    </div>
  );
}

/**
 * A 5px vertical drag handle for a column edge.
 *
 * `onMove` is handed where the edge should be — pixels from the leading edge of the
 * row the handle is in — rather than how far the pointer travelled, and the reason is
 * the defect this replaces. The old handler read the column's current width out of the
 * render that started the drag and added one frame's movement to it, so every move
 * computed `widthWhenTheDragStarted + aFewPixels`: the column twitched around its
 * starting size and would not follow the pointer anywhere. Reported as "file explorer
 * pane cannot resize", which is what it looks like from outside.
 *
 * The arrow keys keep a relative step, because a key knows a direction and not a
 * position. `beginAxisDrag` carries the rest; see `../lib/drag`.
 */
function ColumnHandle({
  onMove,
  onNudge,
}: {
  onMove: (position: number, extent: number) => void;
  onNudge: (delta: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cancel = useRef<(() => void) | null>(null);

  // A handle unmounted mid-drag — hiding the explorer, or a window narrow enough to
  // collapse a two-column surface — must not leave the drag running on `window`.
  useEffect(() => {
    return () => {
      cancel.current?.();
    };
  }, []);

  return (
    <div
      ref={ref}
      className="handle-col"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("app.resize.label")}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onNudge(-16);
        else if (e.key === "ArrowRight") onNudge(16);
        else return;
        e.preventDefault();
      }}
      onPointerDown={(event) => {
        const handle = ref.current;
        const container = handle?.parentElement;
        if (!handle || !container) return;
        event.preventDefault();

        cancel.current?.();
        handle.setAttribute("data-dragging", "true");
        cancel.current = beginAxisDrag({
          event: event.nativeEvent,
          handle,
          container,
          axis: "x",
          onMove,
          onEnd: () => {
            handle.removeAttribute("data-dragging");
            cancel.current = null;
          },
        });
      }}
    />
  );
}

// -------------------------------------------------------------------- chrome

/**
 * Present in the accessibility tree, absent to the eye.
 *
 * A live region has to be in the document *before* the sentence it announces arrives:
 * a region inserted together with its own first text is announced by no screen reader
 * reliably. So the waiting sentence needs a host that is always there, and an ordinary
 * empty element cannot be it — the top bar is a flex row with a gap, and a zero-width
 * child would open an 8px hole in the bar for as long as nothing was waiting.
 *
 * Taken out of flow and clipped to a pixel, which is the one shape that costs no layout
 * and stays in the tree: `display: none` and `visibility: hidden` both remove it, and
 * `width: 0` with `overflow: hidden` collapses the text that is the whole point. The
 * usual recipe pairs `clip-path` with the deprecated `clip` for old engines; only
 * `clip-path` is given, because the one engine this ships in is the system WebView's.
 *
 * This is not a place to put text that is not on screen anywhere else. Everything here
 * is a second rendering of something drawn beside it, for the announcement the drawing
 * cannot make.
 */
export const OFF_SCREEN: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
};

/**
 * How the workspace says how many agents have stopped and are waiting for a decision.
 *
 * One derivation for the two renderings that are on screen at the same moment — the chip
 * in the bar and the live region beside it. A screen reader hearing a different number
 * from the one drawn has no way to tell which of them is the workspace's answer, and the
 * count is the product's most consequential single number.
 */
export function waitingPhrase(count: number): string {
  return t("waiting.agents", { n: count });
}

/**
 * What to announce about commands that ended in panes the user is not looking at.
 *
 * The newest one, named, plus a count of the others — not a list. A live region reads its
 * whole content, and four commands ending during one build is four sentences interrupting
 * whatever else was being read; what a listener needs is that something ended, which one,
 * and whether there is more to go and look at.
 *
 * "Newest" is the last entry of `finishedBlocks`, and that is recency only because two
 * separate things hold. Insertion order is the iteration order for an object whose keys
 * are all pane ids — every one of them a non-numeric string, where anything integer-like
 * would silently sort ahead of them. And `noteBlockFinished` deletes a pane's entry
 * before writing the new one, because a spread over a key that is already there updates
 * it *in place*: without that delete, a pane finishing its second command left an older
 * pane's finish last, and the sentence came out identical to the one already in the
 * region — so the live region did not change and nothing was read at all. Stated here
 * because both look incidental from this end and the store is where they are kept.
 *
 * The empty string while nothing has finished out of sight, which is what makes the
 * arrival of a sentence an announcement rather than a node nothing was watching.
 */
export function finishedElsewhere(
  finished: Record<string, FinishedBlock>,
  masked = (text: string) => text,
): string {
  const all = Object.values(finished);
  const newest = all[all.length - 1];
  if (!newest) return "";
  const others = all.length - 1;
  return (
    t("app.finishedInAPaneYou", { command: masked(newest.command), status: api.blockStatusWord(newest.status) }) +
    (others > 0 ? t("app.andMore", { others }) : "")
  );
}

/**
 * The count drawn beside a place in the sidebar, and what that count is.
 *
 * One place carries one, Review, and only while it is above zero: a count that is always
 * present and sometimes says nothing teaches the eye to stop reading it. `reads` is what
 * the row is named with, so a pointer and a screen reader are told the same thing.
 *
 * **Agents, Specs and Debug each carried a badge until spec 048 and none does now.** What
 * they counted is in the sidebar's two fixed places: an agent or a plan waiting is a row in
 * the waiting slot, and errors nobody has looked at are the problem row. A second count
 * beside a label would be two answers to one question.
 *
 * The count is Review's change sets (T076): `useChangeSetCount` in
 * `surfaces/review/changesets.ts`, which keeps the list's own test for an agent's copy.
 */
export function badgeFor(
  surface: Surface,
  counts: { changeSets: number },
): { count: number; reads: string } | null {
  if (surface === "review" && counts.changeSets > 0) {
    const n = counts.changeSets;
    return { count: n, reads: t("app.changeSetsToReview", { n }) };
  }
  return null;
}


/**
 * The drag payload's type.
 *
 * A private type rather than `text/plain`, so a tab dragged out of the window and let go
 * over another application's text field cannot paste anything into it. Nothing reads the
 * payload back — see the drag handler for why it is written at all.
 */

/**
 * Where a tab dropped against `target` ends up.
 *
 * The gap the pointer is aiming at is an index into the strip as it stands, while
 * `moveTab` takes an index into the strip with the dragged tab already lifted out — so a
 * tab moving towards the end lands one place earlier than the gap it was dropped into.
 * Getting this wrong does not fail loudly: it drops the tab one short of where it was
 * released, in one direction only.
 */
function dropIndex(from: number, target: number, before: boolean): number {
  const insertAt = before ? target : target + 1;
  return from < insertAt ? insertAt - 1 : insertAt;
}

/**
 * The insertion line: 2px on the leading or trailing edge, along the strip's own axis.
 *
 * The only `box-shadow` any component writes, and deliberately not the product's one
 * shadow. `--shadow-overlay` is *elevation* — the thing that says a surface is floating
 * above the app — and the design allows it on overlays and nowhere else. This is an
 * inset 2px rule in the accent, which is a line drawn with the shadow property rather
 * than an elevation: the same 2px accent edge `.nav-item` and `.list-row` draw with a
 * border, on the one control where a border cannot be used. See the note at the call
 * site for why.  */
function insertionLine(before: boolean, vertical: boolean): string {
  const offset = before ? "2px" : "-2px";
  return vertical
    ? `inset 0 ${offset} 0 0 var(--primary)`
    : `inset ${offset} 0 0 0 var(--primary)`;
}

/** The ink of a tab's mark. Amber is the foreground's: waiting is said by the glyph. */
const TAB_TONE: Record<string, string> = {
  teal: "text-(--activity)",
  green: "text-success",
  amber: "text-foreground",
  red: "text-destructive",
  muted: "text-muted-foreground",
};

/**
 * The shape a finished Block's status takes on a tab.
 *
 * Beside `toneForStatus` in spirit and deliberately not inside it: that function answers
 * what colour the status is and is read by four other call sites, three of which draw a
 * dot and have no room for three characters. The two are used together here, so a status
 * whose colour and whose shape disagreed would be visible in one place.
 *
 * `interrupted` is the one that needed thought. It is not a failure — a command somebody
 * stopped is a command that did what it was told — so it takes neither ✓ nor ✗, and the
 * tilde is the shape of a thing that stopped part way. Anything the Block engine reports
 * that is none of these keeps the resting brackets rather than being guessed at.
 */
function statusGlyph(status: api.BlockStatus): string {
  switch (status) {
    case "succeeded":
      return "[✓]";
    case "failed":
      return "[✗]";
    case "interrupted":
      return "[~]";
    default:
      return "[ ]";
  }
}

/**
 * Zone 3's tab row.
 *
 * `trailing` is the one thing in this strip that is not a workspace tab, and it exists
 * so the Debug surface can put its log *in* the tab row rather than beside it — spec
 * 21.2's "a tab in zone 3's tab row alongside the shell panes". It is a prop rather than
 * a member of `Tab` on purpose: a `Tab` owns a pane tree, a title that follows its
 * panes, a close, a rename and a place in the drag order, and the log has none of those.
 * Putting it in the model would mean every one of those paths growing a branch for the
 * one tab that is not a tab.
 *
 * `onSelectTab` is the other half of that arrangement. From Debug, choosing a shell tab
 * means "show me that tab", and the panes are on the Terminal surface — so the surface
 * has to move with the selection. The default is the plain one the Terminal surface
 * wants, because there it is already where the panes are.
 */
/** Mark the space a carried tab would go to. Written to the element, as a pane's drop zone is. */
function showSpaceDrop(space: string | null): void {
  for (const el of document.querySelectorAll("[data-space]")) {
    el.toggleAttribute("data-drop", el.getAttribute("data-space") === space);
  }
}

export function TabStrip({
  trailing,
  onSelectTab,
}: {
  /** One entry after the tabs, drawn as a tab and owning none of a tab's behaviour. */
  trailing?: { label: string; title: string; selected: boolean; onSelect: () => void };
  /** What selecting a shell tab does, when it is more than making it active. */
  onSelectTab?: (tabId: string) => void;
} = {}) {
  const masked = useMasked();
  const s = useWorkspace();
  // The strip is the space on screen's, and the tab in front of it stays selected while a pane
  // floating over it or docked beside it has the keyboard (#930).
  const tabs = stripTabs(s);
  const frontId = frontTab(s)?.id ?? null;
  const keymap = useKeymap();
  // The tab the pointer or the keyboard is on, which is the only one that shows its ✕.
  // Local state rather than CSS, because these styles are inline and a hover rule cannot
  // be written in a style attribute.
  const [hovered, setHovered] = useState<string | null>(null);
  // The tab a drop is currently aimed at, and which side of it. The only thing drawn from
  // it is a line: no ghost card, no lift, no scaling. A tab is 26px tall, and one that
  // grows while it moves covers the two tabs the drop is being aimed between.
  const [dropAt, setDropAt] = useState<{ tabId: string; before: boolean } | null>(null);
  // The tab being dragged. A ref rather than the drag payload, because `dragover` — where
  // the insertion line is decided — is not allowed to read the payload at all; only
  // `drop` is. Nothing outside this window can start one of these drags, so a ref is not
  // a shortcut around a case that exists.
  const dragging = useRef<string | null>(null);
  // The strip itself, because the item under the pointer is found by asking this
  // element's tabs for their boxes — see `lib/reorder.ts` for why that is not
  // `elementFromPoint`.
  const stripRef = useRef<HTMLDivElement | null>(null);
  // A row of tabs wider than the band scrolls, and a tab opened by a chord is off its end.
  // Optional, because jsdom has no `scrollIntoView`.
  useEffect(() => {
    const selected = stripRef.current?.querySelector('[role="tab"][aria-selected="true"]');
    selected?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [s.activeTabId, s.tabs.length]);
  // Whether the press that is ending was a drag. A `click` still fires after one, and
  // acting on it would select whichever tab the pointer was released over rather than
  // the one that was pressed. Cleared on the next press, not in the click handler
  // alone: a drag that ends outside the strip produces no click at all, and a flag left
  // standing would swallow the next real one.
  const dragged = useRef(false);
  // The live gesture's cancellation, so a tab unmounted mid-drag does not leave
  // listeners on `window` reordering a strip nobody is touching.
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), []);
  // The tab being renamed, and what has been typed into it so far. Held here rather than
  // in the store because it is not workspace state: an abandoned rename should leave no
  // trace, and nothing outside this strip can act on a half-typed name.
  // `group`: the field names the tab's group rather than the tab (#572).
  const [renaming, setRenaming] = useState<{
    tabId: string;
    value: string;
    group?: boolean;
  } | null>(null);
  // Which tab was right-clicked, and where. Local for the same reason: a menu is a
  // gesture in progress, not something the workspace has a state about.
  const [menu, setMenu] = useState<{ tabId: string; x: number; y: number } | null>(null);
  const windows = useOtherWindows(menu !== null);
  // Escape has to un-commit a rename that blur is about to commit, and blur fires after
  // the state update that removes the input. A ref, because the blur handler reads it in
  // the same tick and a state write would not be visible yet.
  const abandoned = useRef(false);
  const picked = usePickedTabs();
  // A strip at the side says more of each tab, and can be searched (#974).
  const vertical = s.appearance.tabBarPosition === "left" || s.appearance.tabBarPosition === "right";
  useSideTabReads(vertical);
  const facts = useSideTabFacts();
  const [typed, setTyped] = useState("");
  const query = vertical ? typed.trim() : "";
  const folderColours = useFolderColours();
  useEffect(() => {
    void loadFolderColours();
    // Another window may have changed one while this one was behind it.
    const reread = () => void loadFolderColours();
    window.addEventListener("focus", reread);
    return () => window.removeEventListener("focus", reread);
  }, []);
  /**
   * The tab to put the keyboard back on when a rename ends at the keyboard's own request.
   *
   * The field replaces the whole tab button rather than sitting inside it, so closing it
   * left `document.activeElement` on `<body>` — from where the strip answers no arrow
   * keys and Tab restarts at the top of the document. The same defect the Deck's row
   * rename had and the same fix, because a field that takes the keyboard has to give it
   * back to the thing that opened it.
   *
   * Set only by Return and Escape, never by `onBlur`: a blur is also what clicking
   * another control produces, and pulling focus back to the tab after one would take the
   * keyboard away from whatever the user had just pressed.
   */
  const returnToTab = useRef<string | null>(null);
  useEffect(() => {
    const id = returnToTab.current;
    if (renaming !== null || id === null) return;
    returnToTab.current = null;
    // After the render that closed the field, so the button being focused is the one that
    // has just come back rather than the node React removed with the field.
    // A tab that has just joined a collapsed group is hidden; its group's button stands in.
    const group = useWorkspace.getState().tabs.find((tab) => tab.id === id)?.group;
    (
      document.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`) ??
      (group ? document.querySelector<HTMLElement>(`[data-tab-group="${CSS.escape(group)}"]`) : null) ??
      // Renamed to something the search does not match, so it is the search that hides it.
      document.querySelector<HTMLElement>("[data-side-tab-search]")
    )?.focus();
  }, [renaming]);

  // The menu closes on the next click anywhere and on a resize, which is `ContextMenu`'s
  // arrangement in `TerminalPane` and is here for the same reason: a menu positioned in
  // viewport coordinates is wrong the moment the window it was measured against changes
  // size, and a click outside it is how every menu on this platform is dismissed.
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

  /** Take what was typed, or discard it. */
  function endRename(commit: boolean): void {
    const current = renaming;
    setRenaming(null);
    if (!current || !commit) return;
    if (current.group) for (const id of actingOn(current.tabId)) s.setTabGroup(id, current.value);
    else s.renameTab(current.tabId, current.value);
  }

  /**
   * Open the rename field on one tab, seeded with what that tab currently reads.
   *
   * One function for both routes rather than two call sites that happen to agree. The
   * double-click has worked since tabs could be renamed at all and nothing said so; the
   * menu is the sentence that says so, and a menu that opened a *different* rename would
   * be a second behaviour to keep in step.
   */
  function beginRename(tabId: string, seed: string, group?: boolean): void {
    abandoned.current = false;
    setRenaming({ tabId, value: seed, group });
  }

  // A strip with nothing in it draws nothing — except where the trailing entry is the
  // something: the Debug surface's log tab is there whether or not a shell is open, and
  // a log that vanished with the last pane would be the record disappearing with the
  // thing it recorded.
  if (tabs.length === 0 && !trailing) return null;

  const opens = NEW_TERMINAL[s.appearance.newButtonAction];
  // Null when the tab closed, or a restore replaced the workspace, with the menu still up.
  const menuTab = menu && tabs.find((t) => t.id === menu.tabId);
  const acting = menuTab ? actingOn(menuTab.id) : [];
  // The folder a colour is for: the one whose colour the tab wears, else the pane's own.
  const menuFolder = menuTab ? folderOf(menuTab) : null;

  const rows = vertical ? new Map(tabs.map((tab) => [tab.id, sideTabRow(tab, s, facts)])) : null;
  const matches = (tab: Tab) => !query || tabMatches(tab, rows!.get(tab.id)!, s, query);
  const found = tabs.filter(matches);
  const unseen = query
    ? tabs.filter((t) => !found.includes(t) && panesWith(s, t).some((id) => paneWantsYou(s, id)))
    : [];

  const strip = (
    <div
      ref={stripRef}
      className={vertical ? "flex min-w-0 flex-1 flex-col" : "tv-tabs min-w-0"}
      role="tablist"
      // Named, because `role="tablist"` no longer identifies this strip inside the
      // surface area: the Terminal surface's composer draws the route pair as a
      // segmented control, which is a tablist too, and the dock draws a second one. A query
      // that found the strip by its role alone would now pick whichever came first in
      // document order, which is the same ambiguity `ExplorerColumn` names above.
      data-testid="pane-tab-strip"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      // No border, no background, no radius, in any of the four positions. The strip is
      // part of zone 3 and the well below it is the subject; a rule between the two would
      // draw a second edge a pixel away from the one the well already draws for itself,
      // and a strip with a fill of its own reads as a toolbar the tabs are sitting in.
      // The well's own hairline is what separates the row from the canvas now, which is
      // why the framing and this stripping had to land together.
      // The horizontal strip's box is `.tv-tabs` (`design/tervin/terminal.css`): a 40px band
      // whose tabs are 28px pills, the selected one on `--accent` (`design/screens/Main.html`).
      style={
        vertical
          ? {
              minHeight: 0,
              overflow: "auto",
              padding: "6px 0",
              gap: "2px",
            }
          : { flex: "none" }
      }
    >
      {tabs.map((tab, index) => {
        // The active tab is still the active tab while the trailing entry is showing —
        // the panes are where they were — but only one entry in a tablist may be
        // selected, and the selected one is what is on screen.
        const selected = tab.id === frontId && !trailing?.selected;
        // What floats over a tab goes out of sight with it, so the tab speaks for it.
        const panes = panesWith(s, tab);
        const anyExited = panes.some((id) => s.panes[id]?.exited);
        const anyBell = panes.some((id) => s.panes[id]?.bell);
        // One of the other two sources in `paneWantsYou`. The chord goes to a pane holding a waiting
        // Thread, so a tab holding one says so; reading the bell alone left a tab the
        // chord would open with nothing drawn on it.
        const anyThreadWaiting = threadsNeedingUser(s).some(
          (thread) => panes.some((id) => drawsThread(s, id, thread)),
        );
        // The third source in `paneWantsYou`: a program saying it is blocked on input
        // (OSC 7501). Computed here and not read from that function because the marker
        // has to say which kind of waiting it is, and this one is the program's claim.
        const anyProgramBlocked = panes.some(
          (id) => s.panes[id]?.programStatus?.state === "blocked",
        );
        const anyPassword = panes.some((id) => passwordWaits(s, id));
        const running = runningInPanes(s, panes);
        // One per tab: the marker has one slot, and with a split the first pane to report
        // is as good an answer as any — both are in the tab the user is being sent to.
        const finished = panes.map((id) => s.finishedBlocks[id]).find(Boolean);
        /**
         * What the dot on this tab is saying, or nothing when it is saying nothing.
         *
         * Hoisted out of the marker's `title` because it is read twice now: the tooltip
         * and the accessible name. A `<span>` with no role is not in the accessibility
         * tree at all, so the sentence was drawn for the pointer and for nobody else —
         * a bell, a build still running and a command that just failed were one colour
         * apiece and silence otherwise. `undefined` on an idle tab is the answer, and it
         * is why the role below is conditional: an `img` with no name is worse than no
         * `img`, because a rotor lists it and it identifies nothing.
         */
        const activityBesidesProgram =
          anyBell && anyThreadWaiting
            ? t("app.tabBellAndThread")
            : anyThreadWaiting
              ? t("app.tabThreadWaiting")
              : anyBell
            ? t("app.tabBell")
            : running.length > 1
              ? t("app.commandsStillRunningOldest", { n: running.length, masked: masked(running[0]!.command) })
              : running.length === 1
                ? t("app.stillRunning", { masked: masked(running[0]!.command) })
                : finished
                  ? t("app.finishedStatus", { status: api.blockStatusWord(finished.status), command: masked(finished.command) })
                  : anyExited
                    ? t("app.aPaneInThisTab")
                    : undefined;
        // The program's sentence stands alone or after the bell's and the Thread's, never
        // in place of them and never worded as theirs.
        const activityBesidesPassword = !anyProgramBlocked
          ? activityBesidesProgram
          : anyBell || anyThreadWaiting
            ? t("app.sentenceThen", { first: activityBesidesProgram ?? "", second: t("app.tabProgramBlocked") })
            : t("app.tabProgramBlocked");
        const activity = !anyPassword
          ? activityBesidesPassword
          : anyBell || anyThreadWaiting || anyProgramBlocked
            ? t("app.sentenceThen", { first: activityBesidesPassword ?? "", second: t("app.tabPassword") })
            : t("app.tabPassword");
        /**
         * The same ladder as a shape and a colour, in that order.
         *
         * **A glyph rather than the 5px dot this replaces.** The dot said five things in
         * five colours and no shape, which is `CLAUDE.md`'s instant reject — colour as
         * the only statement of a state — and the sentence above it lived in `title` and
         * `aria-label`, where nobody looking at the screen could read it. The design's own
         * tab marker is a bracketed mono glyph (`Tervin.dc.html:204`) and the brackets are
         * why it survives at the 12px floor: they give the mark an outline to be read against.
         * The colour stays as a second channel; what it no longer is, is the only one.
         *
         * **The fact is activity, and it is not the design's.** The design's glyph is the
         * porcelain's — `[!?]` for modified and untracked, amber while dirty
         * (`:476-478`, `:594`) — and that fact is already on screen, once, in the top
         * bar's git chip at the same three characters. A tab here is a pane tree rather
         * than a repository: several can sit in one worktree, and a pane that has `cd`-ed
         * out of the project sits in none, so a dirty mark per tab is one fact drawn N
         * times. What is per-tab, and has nowhere else to be said, is the bell, the
         * command still running, the one that just finished and the pane that exited.
         *
         * A resting tab draws `[ ]`: the slot is the width of every other glyph, so the
         * row does not move when a command ends, and empty brackets say *nothing to
         * report* where a green dot said something.
         */
        // `[?]` beside the bell's `[!]`: a waiting Thread is a question, and the two
        // are told apart by the glyph because they share waiting's amber.
        const mark = anyBell
          ? { glyph: "[!]", tone: "amber" }
          : anyThreadWaiting
            ? { glyph: "[?]", tone: "amber" }
          : anyProgramBlocked
            ? { glyph: "[>]", tone: "amber" }
          : anyPassword
            ? { glyph: "[*]", tone: "amber" }
          : running.length > 0
            ? { glyph: "[…]", tone: "teal" }
            : finished
              ? { glyph: statusGlyph(finished.status), tone: toneForStatus(finished.status) }
              : anyExited
                ? { glyph: "[×]", tone: "muted" }
                : { glyph: "[ ]", tone: "muted" };
        // The same one-slot argument, for a program's OSC 9;4 progress.
        const progress = panes.map((id) => s.panes[id]?.progress).find(Boolean);
        // And for a program's own status report, OSC 7501.
        const programStatus = panes.map((id) => s.panes[id]?.programStatus).find(Boolean);
        // Never folded away with its group: what is typed elsewhere is going to it (#1007).
        const typedInto = broadcastIn(s, tab);
        const shown = masked(tabDisplayTitle(tab, s.panes));
        // What the program actually wrote, before the path was cut to its last segment.
        // The strip shows the segment because sixty characters of `user@host:~/…` is the
        // same sixty characters on every tab; the whole of it is still one hover away,
        // and equal to `shown` whenever nothing was cut.
        const full = masked(tabFullTitle(tab, s.panes));
        // A group's name opens each run of its tabs and is the control that collapses it
        // (#572). Collapsed, it never hides the tab on screen or one that wants you.
        const members = tab.group ? tabs.filter((t) => t.group === tab.group).length : 0;
        // Read from the group's first tab, so a file whose tabs disagree draws one state.
        const inFront = panes.length > 0 ? s.panes[tab.activePaneId ?? ""] : undefined;
        const folderColour = tab.colour || inFront?.remote ? null : folderColourAt(folderColours, inFront?.cwd ?? null);
        const collapsed = !!tab.group && !!tabs.find((t) => t.group === tab.group)!.groupCollapsed;
        // A search is through every tab, so it takes no notice of a collapse and draws no heads.
        const chip = !query && tab.group && tabs[index - 1]?.group !== tab.group && (
          <button
            className="tv-tab"
            data-tab-group={tab.group}
            aria-expanded={!collapsed}
            title={collapsed ? t("app.expandGroup") : t("app.collapseGroup")}
            onClick={() => s.setGroupCollapsed(tab.group!, !collapsed)}
            style={{ flex: "none", gap: 4, ...(vertical ? { margin: "0 6px" } : {}) }}
          >
            {collapsed ? (
              <ChevronRight aria-hidden size={14} />
            ) : (
              <ChevronDown aria-hidden size={14} />
            )}
            <span className="min-w-0 truncate" style={{ maxWidth: 120 }}>
              {tab.group}
            </span>
            {collapsed && <span className="text-muted-foreground">{t("app.tabs", { members })}</span>}
          </button>
        );
        const hidden = query ? !found.includes(tab) :
          collapsed &&
          tab.id !== frontId &&
          !anyBell &&
          !anyThreadWaiting &&
          !anyPassword &&
          !anyProgramBlocked;
        const withChip = (node: React.ReactNode) => (
          <Fragment key={tab.id}>
            {chip}
            {(!hidden || (typedInto && !query)) && node}
          </Fragment>
        );

        // The field replaces the tab rather than sitting inside it. A `<button>` may
        // not contain interactive content — the same rule the ✕ below is a `<span>`
        // for — and a text field inside a control that answers Space by activating is
        // the case where what the browser builds from it stops being a detail.
        if (renaming?.tabId === tab.id) {
          return withChip(
            <div
              key={tab.id}
              className="flex min-w-0 items-center gap-2"
              style={{
                // The same box the tab occupies, so committing or cancelling does not
                // shuffle every tab after it sideways — height and inset both, which is
                // why they moved together when the tab's did.
                height: "var(--tabstrip-h)",
                padding: vertical ? "0 8px" : "0 12px",
                flex: "none",
                minWidth: 0,
                // No fill behind the field. It had one while the selected tab had one
                // too; with the row's chrome gone the field's own accent border is the
                // only mark it needs, and a lone filled box in a flat row reads as a
                // tab that has been selected differently from every other tab.
              }}
            >
              <input
                className="font-mono"
                value={renaming.value}
                // Focused and selected on arrival, so the name can simply be typed
                // over. Guarded, because this runs on every render of an open field
                // and re-selecting under the caret would make it unusable.
                ref={(el) => {
                  if (el && document.activeElement !== el) {
                    el.focus();
                    el.select();
                  }
                }}
                aria-label={renaming.group ? t("app.groupName") : t("app.tabName")}
                // The only place the two rules can be stated: a tab strip has no room
                // for a hint, and a rename that pinned with no way back would be a
                // control that cannot be undone.
                title={t(renaming.group ? "app.tabGroup.help" : "app.tabRename.help")}
                onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    // Claimed before the close, because the effect above reads this after
                    // the render that takes the field away.
                    returnToTab.current = tab.id;
                    endRename(true);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    abandoned.current = true;
                    returnToTab.current = tab.id;
                    endRename(false);
                  }
                  // Everything else stays with the field. `App`'s own listener is on
                  // `window` with capture and has already decided this is not a chord.
                  e.stopPropagation();
                }}
                // Committed rather than discarded, because clicking away from a field
                // you have just typed into is not usually a decision to lose it.
                onBlur={() => {
                  if (!abandoned.current) endRename(true);
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  // The accent border, which is the whole of the field's chrome. The
                  // fill and the ink are the element rule's in `tervin/app.css` and were
                  // repeated here; the corner was a `2` on no scale this product has,
                  // and dropping it lets the field take the element rule's corner like
                  // every other input.
                  border: "1px solid var(--primary)",
                  // The face comes from `.mono`, which carries the ligature setting
                  // too. Only the size is set here: a form control inherits neither
                  // from the strip around it.
                  fontSize: "12px",
                  // The inline rung, in a 36px strip. It was `calc(--tabstrip-h - 8px)`
                  // — 21, a height derived from the strip rather than chosen, and one
                  // pixel off the rung the rest of the product's small controls sit on.
                  padding: "0 4px",
                  height: "28px",
                }}
              />
            </div>
          );
        }

        return withChip(
          <button
            key={tab.id}
            role="tab"
            // How the keyboard is put back on this tab after its rename field closes. The
            // field replaces the whole button rather than sitting inside it, so the node
            // React draws afterwards is a new one and remembering the old element would
            // not have worked; the tab has no id in the DOM to find it by, so it gets one.
            data-tab={tab.id}
            aria-selected={selected}
            data-picked={picked.includes(tab.id) || undefined}
            onClick={(e) => {
              // A drag that ended over another tab still produces a click, and acting on
              // it would move the user to whichever tab they dropped onto rather than
              // leaving them where the reorder put things.
              if (dragged.current) return;
              // ⌘ adds one tab to the picked and ⇧ every tab up to it, as in a list in Finder;
              // neither moves you. ⌃ is ⌘ elsewhere, and on macOS never gets here.
              if (e.metaKey || e.ctrlKey) return pickTabs(toggled(picked, found.some((f) => f.id === frontId) ? frontId : null, tab.id));
              if (e.shiftKey) return pickTabs(rangeTo(found.map((t) => t.id), frontId, tab.id));
              pickTabs([]);
              if (onSelectTab) onSelectTab(tab.id);
              else s.setActiveTab(tab.id);
            }}
            // Pointer events rather than the HTML5 drag model, and not by preference:
            // `dragDropEnabled` is true so that a file dragged from Finder arrives with a
            // real path, and with it on nothing in this window receives a `dragover` at
            // all. `lib/reorder.ts` carries that argument in full. The arithmetic below —
            // `dropIndex`, and which half of a tab the pointer is over — did not change.
            onPointerDown={(e) => {
              // Left button only, and never a ⌃-click: that is the context menu on macOS
              // and must not begin a gesture that ends in a reorder.
              if (e.button !== 0 || e.ctrlKey) return;
              dragged.current = false;
              cancelDrag.current?.();
              cancelDrag.current = beginReorderDrag({
                origin: { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId },
                handle: e.currentTarget,
                container: stripRef.current ?? e.currentTarget,
                attribute: "data-tab",
                vertical,
                outside: {
                  attribute: "data-space",
                  onOver: showSpaceDrop,
                  onDrop: (space) => moveTabsToSpace(useWorkspace, actingOn(tab.id), space),
                },
                onStart: () => {
                  dragging.current = tab.id;
                  dragged.current = true;
                },
                onOver: (point) =>
                  setDropAt(point === null ? null : { tabId: point.id, before: point.before }),
                onDrop: (point) => {
                  const from = s.tabs.findIndex((t) => t.id === dragging.current);
                  // The drop consumes the drag, whatever it turns out to have been aimed
                  // at.
                  dragging.current = null;
                  setDropAt(null);
                  if (from === -1) return;
                  const together = actingOn(s.tabs[from]!.id);
                  if (together.length > 1) {
                    const target = s.tabs.findIndex((t) => t.id === point.id);
                    s.moveTabs(together, point.before ? target : target + 1);
                    return;
                  }
                  s.moveTab(
                    s.tabs[from]!.id,
                    dropIndex(
                      from,
                      s.tabs.findIndex((t) => t.id === point.id),
                      point.before,
                    ),
                  );
                },
                // Every other ending — a click, Escape, a release over the strip's own
                // padding — leaves the order alone and takes the insertion line down.
                onCancel: () => {
                  dragging.current = null;
                  setDropAt(null);
                },
                onOutside: () => void dropOutside(actingOn(tab.id).map((tabId) => ({ tabId }))),
              });
            }}
            // The single click underneath still runs, and should: double-clicking a
            // background tab moves to it and then renames it, which is the order the
            // two things want to happen in anyway.
            //
            // Seeded with what the tab currently reads, so renaming a tab that is
            // wearing its pane's title starts from that title rather than from blank.
            onDoubleClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey) beginRename(tab.id, shown);
            }}
            // The gesture nobody had to be told about, made findable. Renaming has
            // worked by double-click since tabs could be renamed at all and there was
            // no route to it anyone could see — a feature that ships and is never
            // discovered is the shape of thing the honesty rule is about from the other
            // side. The double-click stays; this is a second door to the same field.
            onContextMenu={(e) => {
              e.preventDefault();
              // The `click` listener that closes the menu is on `window` and fires on
              // the way back up from this press on some platforms. Stopping here means
              // the menu is not opened and closed by one gesture.
              e.stopPropagation();
              setMenu({ tabId: tab.id, x: e.clientX, y: e.clientY });
            }}
            onMouseEnter={() => setHovered(tab.id)}
            onMouseLeave={() => setHovered((id) => (id === tab.id ? null : id))}
            onFocus={() => setHovered(tab.id)}
            onBlur={() => setHovered((id) => (id === tab.id ? null : id))}
            className="tv-tab"
            style={{
              // Where the drop would land. An inset shadow rather than a border, because
              // a border changes the box the tab is laid out in and every tab after it
              // would shift while the pointer moved.
              boxShadow:
                dropAt?.tabId === tab.id ? insertionLine(dropAt.before, vertical) : undefined,
              // The facts take a line of their own under the name, so the box wraps.
              ...(vertical
                ? {
                    justifyContent: "flex-start",
                    flexWrap: "wrap",
                    rowGap: 2,
                    height: "auto",
                    minHeight: 28,
                    padding: "5px 10px",
                    margin: "0 6px",
                  }
                : {}),
            }}
          >
            {/* One slot, five things it can say, in the order they need answering.
                A bell outranks the rest: it is a program asking for someone now, and it
                is cleared by selecting the tab. A running command outranks a finish,
                which outranks an exit — the exit is a state the tab will stay in and can
                be read whenever, while the running one changes under you and the finish
                is news.

                The finished rung takes the Block's own status colour and the glyph that
                goes with it, so the tab and the row in History cannot say different
                things about the same command. It is cleared the same way the bell is: by
                putting the pane where it happened back on screen.

                `role="img"` only where there is a sentence to be the name of: an `img`
                with no name is listed by a rotor and identifies nothing, and a resting
                tab's brackets are punctuation a screen reader should not read out. */}
            {/* Nothing at rest, and nothing for a command running in the tab already on
                screen, whose pane header says Running: the design's tabs carry a glyph only
                when a pane is waiting on you (`design/screens/Approval.html`). */}
            {!(mark.glyph === "[ ]" || (selected && mark.glyph === "[…]")) && (
            <span
              data-tab-activity
              data-tone={mark.tone}
              className={TAB_TONE[mark.tone]}
              style={{
                flex: "none",
                // The chrome's own mono, not the terminal's. `--font-mono` is whatever
                // face the user chose for their shell and the vocabulary here includes
                // ✓ and ✗, neither of which a shell font is required to carry.
                fontFamily: '"Geist Mono", var(--font-mono)',
                fontSize: "12px",
                // Three advances of the chrome's own mono, held whatever is in them.
                // ✓ and ✗ are absent from both bundled faces,
                // so they fall to the system face and arrive at a
                // different advance from the brackets around them. Without a fixed slot
                // the tab's label would move a pixel or two the moment a command
                // finished, which is the same treatment and the same reason the close ✕
                // at the other end of this tab is given a 14px box.
                width: "3ch",
                textAlign: "center",
              }}
              role={activity ? "img" : undefined}
              aria-label={activity}
              aria-hidden={activity ? undefined : true}
              title={activity}
            >
              {anyThreadWaiting && !anyBell ? (
                <span className="tv-tab-waiting">
                  <Pause aria-hidden size={14} />
                </span>
              ) : (
                mark.glyph
              )}
            </span>
            )}
            {picked.includes(tab.id) && <Check role="img" aria-label={t("app.tabPicked")} size={14} className="flex-none" />}
            {tab.pinned && (
              <Pin role="img" aria-label={t("app.tabPinned")} size={12} className="flex-none text-muted-foreground" />
            )}
            {/* The folder's, where the tab has none of its own (#975). */}
            {folderColour && (
              <span
                data-folder-colour={folderColour.colour}
                role="img"
                aria-label={t("app.folderColour", { ...folderColour, folder: folderName(folderColour.folder) })}
                title={t("app.folderColour", folderColour)}
                className="size-2 flex-none rounded-[2px]"
                style={{ background: findPalette(s.appearance.themeId).ansi[folderColour.colour] }}
              />
            )}
            {/* The colour someone gave the tab, drawn in the palette's own ANSI hue so it
                follows the theme, and named for a screen reader and on hover (#572). */}
            {tab.colour && (
              <span
                data-tab-colour={tab.colour}
                role="img"
                aria-label={t("app.colour", { colour: tab.colour })}
                title={t("app.colour", { colour: tab.colour })}
                style={{
                  flex: "none",
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  background: findPalette(s.appearance.themeId).ansi[tab.colour],
                }}
              />
            )}
            <span
              // From nothing and growing beside a wrap, or a long name would take a line of its own.
              className={vertical ? "min-w-0 flex-[1_1_0] truncate text-left" : "min-w-0 truncate"}
              // Named in full on hover, because the strip truncates and a pinned name is
              // one someone chose. `full` rather than `shown` is the other half of the
              // shortening: the tab reads `tervin` and the hover still says which
              // `~/Projects/tervin` that is, which is the only thing lost by cutting the
              // path — and the only reason cutting it is safe.
              title={tab.titlePinned ? t("app.renamed", { shown }) : full}
            >
              {shown}
              {/* Said in words beside the glyph, because the glyph's colour is not allowed to
                  carry the state alone (`design/screens/Approval.html`'s tab). */}
              {anyThreadWaiting && " · waiting"}
              {/* One pane fills this tab and the others are hidden; the pane's header says
                  how many and whether any wants you (spec 051, US4). */}
              {tab.zoomedPaneId && zoomHides(s, tab.zoomedPaneId) && " · zoomed"}
            </span>
            {/* A name somebody typed, said on the tab rather than only in its tooltip.
                The difference it marks is real and invisible otherwise: every other tab
                in the strip is wearing whatever its pane last called itself and will
                change under you, and this one will not. `named` and not `pinned`, which is
                what a tab kept at the front is (#975); the sentence is in the tooltip, where
                there is room for it. Deliberately not truncated: it is five characters that
                either fit or are not worth drawing, and the title beside it is the thing
                that gives way. */}
            {tab.titlePinned && (
              <span
                className="text-muted-foreground"
                title={t("app.tabTitle.typed")}
                style={{ flex: "none", fontSize: "12px" }}
              >{t("app.named")}</span>
            )}
            {typedInto && (
              <span
                data-tab-broadcast
                className="inline-flex flex-none items-center gap-1 text-foreground"
                title={t("app.tabBroadcast.why", { panes: masked(typedInto) })}
                style={{ fontSize: "12px" }}
              >
                <Radio aria-hidden size={12} />
                {t("app.tabBroadcast")}
              </span>
            )}
            <MutedMark tab={tab} />
            {/* Only when split, and marked as a count: a bare number after the title
                reads as part of the name, which made a new pane look like a rename. */}
            {/* The program's own progress, via OSC 9;4, worded by the same function
                the Block row uses so the two cannot disagree about one program. Text
                only, never a bar: `indeterminate` carries no number, and a bar drawn
                without one would be an invention. */}
            {progress && (
              <span className="text-muted-foreground tabular-nums" title={progressTitle(progress)}>
                {progressLabel(progress)}
              </span>
            )}
            {/* What a program in this tab says about itself, with whose words they are
                written out on the tab and not left to a tooltip. */}
            {/* Here as well as on the pane's head, which a pane alone in its tab does not draw. */}
            {panes.some((id) => s.panes[id]?.agentPaused) && (
              <span className="text-muted-foreground" title={t("pane.agentPaused.title")}>
                {t("pane.agentPaused")}
              </span>
            )}
            {programStatus && (
              <span className="text-muted-foreground" data-program-status={programStatus.state}>
                {programStatusLabel(programStatus.state)}
              </span>
            )}
            {/* A span rather than a button, because the tab is already a button and a
                button inside a button is invalid HTML — React warns, and what the
                browser builds from it is its own guess.

                `stopPropagation` is the whole behaviour: without it the click reaches
                the tab underneath and selects the tab on its way to closing it, so
                closing a background tab would first move the workspace to it. */}
            <span
              role="button"
              tabIndex={-1}
              aria-label={t("app.close2", { shown })}
              // The chord is named only on the selected tab, because that is the tab it
              // closes. Offering it beside a background tab's ✕ would read as a second
              // way to do what the pointer is about to do, and it is not one.
              title={selected ? withChord(keymap, t("app.closeTab"), "tab.close") : t("app.closeTab")}
              data-tab-close
              onClick={(e) => {
                e.stopPropagation();
                requestCloseTab(tab.id);
              }}
              style={{
                // Laid over the tab's trailing padding rather than reserving a slot, so a
                // tab is as wide as its name (`design/screens/Main.html`) and still does not
                // change width on hover and shuffle every tab after it sideways.
                position: "absolute",
                [s.appearance.tabCloseSide]: 2,
                ...(vertical ? { top: 5 } : {}),
                width: 16,
                textAlign: "center",
                borderRadius: 6,
                background: "var(--accent)",
                // Shown under the pointer or the keyboard only: the design's selected tab
                // carries no cross either.
                visibility: hovered === tab.id ? "visible" : "hidden",
                color: "var(--muted-foreground)",
                // A span's cursor is the text caret and a button's is the arrow. This is
                // a control, so it takes the arrow; `[data-tab-close]:hover` in
                // `tervin/terminal.css` carries its hover, which an inline style cannot express.
                cursor: "default",
              }}
            >
              ✕
            </span>
            {rows && <SideTabFacts row={rows.get(tab.id)!} />}
          </button>
        );
      })}

      {/* The one entry that is not a workspace tab. Drawn as a tab and behaving as
          none: no state dot, because it has no pane whose bell or exit it could report;
          no ✕, because it is not closed but navigated away from; not draggable, because
          the order it would move within belongs to the tabs. What it shares with them is
          the shape, the face and the selection mark, which is the whole claim — this is
          the same row, with one more thing in it. */}
      {trailing && (
        <button
          role="tab"
          aria-selected={trailing.selected}
          data-testid="tabstrip-trailing"
          onClick={trailing.onSelect}
          title={trailing.title}
          className="tv-tab"
          style={{
          }}
        >
          {trailing.label}
        </button>
      )}

      <button
        className="tv-tab"
        onClick={() => runAction("terminal.new", null)}
        title={withChord(keymap, opens.label, "terminal.new")}
        aria-label={opens.label}
        style={{ padding: "0 6px" }}
      >
        <Plus aria-hidden size={16} />
      </button>

      <div className="min-h-0 min-w-0 flex-1" />

      {!vertical && <RecordingNote />}

      {menu && menuTab && (
        <TabMenu
          x={menu.x}
          y={menu.y}
          count={acting.length}
          pinned={acting.every((id) => s.tabs.find((t) => t.id === id)?.pinned)}
          muted={acting.every((id) => s.tabs.find((t) => t.id === id)?.muted)}
          onMute={() => {
            s.setTabsMuted(acting, !acting.every((id) => s.tabs.find((t) => t.id === id)?.muted));
            setMenu(null);
          }}
          windows={windows}
          onWindow={(to) => {
            void sendToWindow(acting.map((tabId) => ({ tabId })), to);
            setMenu(null);
          }}
          onRename={() => {
            beginRename(menuTab.id, tabDisplayTitle(menuTab, s.panes));
            setMenu(null);
          }}
          onPin={() => {
            s.setTabsPinned(acting, !acting.every((id) => s.tabs.find((t) => t.id === id)?.pinned));
            setMenu(null);
          }}
          onClose={() => {
            requestCloseTabs(acting);
            setMenu(null);
          }}
          onCloseOthers={
            otherTabs(acting).length > 0
              ? () => {
                  closeOtherTabs(acting);
                  setMenu(null);
                }
              : null
          }
          colour={menuTab.colour}
          onColour={(colour) => {
            for (const id of acting) s.setTabColour(id, colour);
            setMenu(null);
          }}
          group={menuTab.group}
          groups={[...new Set(tabs.flatMap((t) => (t.group ? [t.group] : [])))]}
          onGroup={(group) => {
            if (group === null) beginRename(menuTab.id, menuTab.group ?? "", true);
            else for (const id of acting) s.setTabGroup(id, group);
            setMenu(null);
          }}
          folder={
            menuFolder && acting.length === 1
              ? {
                  name: folderName(menuFolder.folder),
                  colour: menuFolder.colour,
                  onColour: (colour) => {
                    colourFolder(menuFolder.folder, colour);
                    setMenu(null);
                  },
                }
              : null
          }
        />
      )}
    </div>
  );
  if (!vertical) return strip;
  return (
    // A vertical strip is the only arrangement that stays readable with twenty tabs open.
    <div className="flex min-h-0 flex-none flex-col" style={{ width: TAB_STRIP_W }}>
      <SideTabSearch
        value={typed}
        onChange={(value) => {
          // A picked tab the search hides would be closed or moved with the ones on screen.
          pickTabs([]);
          setTyped(value);
        }}
        onFirst={() => {
          if (!found[0]) return;
          pickTabs([]);
          (onSelectTab ?? s.setActiveTab)(found[0].id);
        }}
        note={
          query
            ? [
                t("sideTab.shown", { shown: found.length, n: tabs.length }),
                ...(unseen.length > 0 ? [t("sideTab.hiddenWaiting", { n: unseen.length })] : []),
              ].join(" · ")
            : null
        }
      />
      {strip}
    </div>
  );
}

/**
 * Whether Tervin is forming Blocks out of what the focused pane is drawing, in words.
 *
 * The redesign puts this at the right-hand end of the tab row, and it is there because
 * of what the alternate screen does: a full-screen program paints the whole grid and
 * writes no prompt marks, so Block capture stops — real behaviour, described in
 * ARCHITECTURE.md, and until now visible only by noticing that no new rows appeared.
 * A capture that silently stops is exactly the shape the honesty rule refuses.
 *
 * Four answers, and the last is the one that makes the other three worth drawing:
 *
 * - **A program owns the grid.** Nothing is being recorded, and the sentence says which
 *   command the shell reported starting when it knows of one. It never claims that
 *   command is the program on screen — see `AltScreenStrip`, which carries the same care.
 * - **The pane is not marking commands at all**, because nothing on the far side sends a
 *   prompt mark. `noBlocksReason` is the store's own record of that, set from
 *   `pane://integration`, and it is a different sentence from the one above: the first is
 *   temporary and this one lasts until a hook is installed.
 * - **Runs are being recorded and cannot be drawn where they happened**, because this
 *   pane's own prompt stopped sending the mark that says where it ends.
 *   `unplacedBlocksReason` is that one, and it is the state this note was silent through:
 *   a prompt framework that rebuilds the prompt string takes `133;B` with it and leaves
 *   `133;A`, `133;C` and `133;D` arriving, so every signal the note read as health was
 *   still there while the well drew nothing. "not forming runs" would have been false —
 *   they form — and "recording every line" was what it said instead.
 * - **Recording every line**, which is the resting state and the only one that may claim
 *   it, because it is drawn exactly when none of the three refusals is.
 *
 * Nothing at all when there is no focused pane. A note about what is being recorded, over
 * no pane, would be a claim about a shell that does not exist.
 *
 * ## Why the resting state is drawn quieter than the other two
 *
 * All three were set in uppercase mono with `.08em` of tracking, which is the loudest
 * treatment in this row — and the state it was loudest in is the one that is true
 * essentially always. `RECORDING EVERY LINE` was the largest signal in zone 3 and said
 * the least: it is *nothing is wrong*, shouted, next to a tab whose name had been
 * truncated to make room for it.
 *
 * So the case and the tracking are now the mark, and they mark a refusal. The two
 * sentences that say Tervin is **not** recording keep the treatment they had, because
 * each is a capability being withdrawn and that is the whole reason this note exists.
 * The resting one keeps its words — the state is not removed and the claim is not
 * hedged — and gives up the shout: lower case, no tracking, `--muted-foreground`.
 *
 * A weight told by case alone is a state told by styling, which `DESIGN.md` refuses
 * everywhere it is the *only* carrier. It is not the only carrier here: all three
 * sentences are words, and a reader who cannot tell the treatments apart reads exactly
 * the same three claims. What the case adds is which one to look at first.
 */
export function RecordingNote() {
  const s = useWorkspace();
  const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId ?? null;
  const altScreen = useAltScreen(paneId);
  const running = paneId ? runningInPanes(s, [paneId])[0]?.command : undefined;
  const noBlocks = paneId ? (s.panes[paneId]?.noBlocksReason ?? null) : null;
  const unplaced = paneId ? (s.panes[paneId]?.unplacedBlocksReason ?? null) : null;

  if (paneId === null) return null;

  // A capability is being withdrawn, rather than held. The three are one boolean because
  // they are treated as one thing everywhere below — the ink, the case and the tracking
  // all say "read this", and the resting state says none of them. A partial withdrawal
  // is still a withdrawal: the well has stopped drawing, which is the product's visible
  // promise, and a quieter treatment for it would be grading how bad a refusal is.
  const refusing = altScreen || Boolean(noBlocks) || Boolean(unplaced);

  // The sentence shown in full where there is room for it, which is whichever refusal
  // the note is short for. Read once so the note and its title cannot come apart.
  const reason = noBlocks ?? unplaced;

  // The resting state draws nothing: the design's band holds tabs and `+` only, and
  // "recording every line" is the state that is true essentially always. The three
  // refusals below still say so, because each is a capability being withdrawn.
  if (!refusing) return null;

  const note = altScreen
    ? running
      ? (
          <>
            {/* In its own case: a command in capitals is a different command. */}
            <span className="tracking-normal normal-case">{running}</span>{" "}{t("app.ownsTheGridNotRecording")}</>
        )
      : t("app.aProgramOwnsTheGrid")
    : noBlocks
      ? t("app.notFormingRuns")
      : unplaced
        ? // Both halves, because either alone is the misreading: "recording" without
          // "not drawing" is the claim that was already being made, and "not drawing"
          // without "recording" reads as the row above it.
          t("app.recordingRunsNotDrawingThem")
        : t("app.recordingEveryLine");

  return (
    <span
      data-testid="recording-note"
      className="min-w-0 truncate"
      data-refusing={refusing || undefined}
      // The pane's own sentence, in full, for the two states that have more to say than a
      // tab row has room for. Both are written where the event is received and are
      // sentences rather than codes, so each is shown as one rather than re-worded here.
      title={altScreen || !reason ? undefined : reason}
      style={{
        flex: "0 1 auto",
        minWidth: 0,
        // The strip stands its tabs on its lower edge and this is not a tab; centred, it
        // reads as a caption on the row rather than as something resting on the well.
        alignSelf: "center",
        // Mono at the micro rung in every state: this is machine vocabulary and a caption
        // on the row rather than something in it, and a size that changed with the state
        // would move the tab beside it every time a program took the grid.
        fontFamily: "var(--font-mono)",
        fontSize: "12px",
        // Case and tracking are the mark, and what they mark is a refusal. All three
        // states wore this, which made the loudest text in zone 3 the one that is true
        // essentially always — `RECORDING EVERY LINE` beside a tab name truncated to make
        // room for it. The resting state keeps its words and gives up the shout.
        textTransform: refusing ? "uppercase" : "none",
        letterSpacing: refusing ? ".08em" : undefined,
        // Muted rather than dim while a refusal is up, and dim while it is not: the two
        // states that say Tervin is *not* recording are the ones worth reading, and the
        // resting one is a caption nobody needs to find.
        color: refusing ? "var(--muted-foreground)" : "var(--muted-foreground)",
        whiteSpace: "nowrap",
      }}
    >
      {note}
    </span>
  );
}

/**
 * Roughly what one hint occupies, in pixels: a key cap, a gap, and a label.
 *
 * An estimate, and said to be one. jsdom lays nothing out and this project wires up no
 * headless browser, so nothing can ask how wide a row came out; the alternative to
 * estimating is a fixed count that is wrong at every width but one. Measured off the
 * design instead: labels in `DEFAULT_BINDINGS` run 8 to 19 characters and average 14,
 * which at 12px in the interface face is around 90px, plus a two-glyph cap and
 * the gap between the pair.
 *
 * Being wrong is bounded in both directions and silent in neither: too generous and the
 * row's `overflow: hidden` clips the last hint rather than wrapping onto a second line
 * — a bar that changed height as focus moved would push the terminal around while
 * someone was reading it — and too mean and the bar names fewer bindings than would
 * have fitted, which the count at the end of the row already accounts for.
 */
const KEY_HINT_WIDTH = 132;

/**
 * Bar width not available to hints: 26px of padding at the two ends, a Hide control at
 * a small button's 28px height and about 60px wide, and around 130px for the sentence
 * saying how many bindings were left out.
 *
 * Rounded up rather than down, because the two directions do not cost the same: too
 * small and the last hint is clipped mid-word by the `overflow: hidden` that keeps this
 * to one line, while too large only means the bar names one fewer binding than it could
 * have and says so in the count it already draws.
 */
const KEY_HINT_RESERVED = 220;

/**
 * The context the hint bar is describing, recomputed when focus moves.
 *
 * `App`'s key handler is given the context by the event it is answering. Nothing hands
 * the bar one, so it asks the same function about `document.activeElement` — and has to
 * be told when that changes, since focus moves with no store change behind it. A store
 * change alone is not enough and neither is focus alone: opening the palette moves the
 * context to `overlay` without moving focus out of the pane, which is exactly the case
 * the bar exists to reflect.
 */
function useKeyContext(): KeyContext {
  const state = useWorkspace();
  const [focused, setFocused] = useState<Element | null>(() => document.activeElement);

  useEffect(() => {
    // `focusin` and `focusout` rather than `focus` and `blur`, which do not bubble and
    // so would never reach a listener on the window. Both read the document rather than
    // the event's target: on the way out the answer is whatever has focus *now*, which
    // is usually the body.
    const note = () => setFocused(document.activeElement);
    window.addEventListener("focusin", note);
    window.addEventListener("focusout", note);
    return () => {
      window.removeEventListener("focusin", note);
      window.removeEventListener("focusout", note);
    };
  }, []);

  // Read again when a held request's deadline passes, since nothing in the store changes
  // then and Cmd+. stops denying at that moment.
  const [, redraw] = useState(0);
  const keyed = keyedApproval(focused, state);
  const endsAt = keyed ? holdEndsIn(keyed, 0) : NaN;
  useEffect(() => {
    const left = endsAt - Date.now();
    if (!(left > 0)) return;
    const timer = setTimeout(() => redraw((n) => n + 1), left + 1);
    return () => clearTimeout(timer);
  }, [endsAt]);

  return keyContextFor(focused, state);
}

/**
 * The bindings in force where the keyboard currently is.
 *
 * The reason it can exist at all is that the keymap is data with context scoping: the
 * bar asks the same object the key handler resolves against, in
 * the same context, so it cannot name a chord that would not fire. Actions
 * `ACTION_STATUS` marks as reaching nothing are left out —
 * `keymap.ts` has the argument, and a row here would be the same fake parity in the
 * place a user is most likely to trust it.
 *
 * A row inside the bottom chrome rather than anything floating: `docs/DESIGN.md`'s
 * Layout section says "Nothing is fixed-position over terminal output", and this is a
 * thin bar the terminal is laid out above, not a thing laid over it.
 */
export function KeyHintBar({ keymap }: { keymap: Keymap }) {
  const context = useKeyContext();
  const [width, setWidth] = useState(() => window.innerWidth);
  const railExpanded = useWorkspace((s) => s.railExpanded);
  const extras = useExtras((s) => s.now);

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Only the actions this keymap actually carries out. `none` is an action nothing
  // dispatches, and `component` is one answered by the component that has focus —
  // `composer.send` is ⌘↵ because the Thread composer reads that keystroke itself, so a
  // bar drawing the chord this keymap holds would name a key that stopped working the
  // moment somebody rebound it. `ACTION_STATUS` has the argument for each; this is the
  // one place a wrong row is a printed instruction rather than a stale tooltip. An id
  // with no entry is one nobody has said anything about — `keymap.test.ts` requires an
  // entry per binding, so that is unreachable in a green tree — and the honest answer
  // for an action whose fate is unrecorded is not to claim it works.
  // `binding.action ?? binding.id` because a user-authored binding's id is generated
  // and says nothing about dispatch; what the map records is the action it carries.
  const listed = keymap
    .activeIn(context)
    .filter((binding) => ACTION_STATUS[binding.action ?? binding.id]?.where === "window")
    .filter((binding) => !isOff(binding.action ?? binding.id, extras));

  // At least one, so the narrowest possible window shows a hint and a count rather
  // than a count alone.
  const sidebar = sidebarIsRail(width, railExpanded) ? SIDEBAR_W.rail : SIDEBAR_W.full;
  const room = Math.max(1, Math.floor((width - sidebar - KEY_HINT_RESERVED) / KEY_HINT_WIDTH));
  const shown = listed.slice(0, room);
  const dropped = listed.length - shown.length;
  const referenceChord = keymap.keysFor("keybindings.reference");

  return (
    <div
      className="flex min-w-0 items-center gap-2"
      data-testid="key-hints"
      style={{
        height: "32px",
        flex: "none",
        padding: "0 13px",
        // A rule, and therefore `--line`. This band sits directly on the status rail,
        // so its top edge and the rail's are two hairlines a few pixels apart: they
        // have to be the same colour or the pair reads as a mistake.
        borderTop: "1px solid var(--border)",
        gap: "13px",
        fontSize: "12px",
        color: "var(--muted-foreground)",
        overflow: "hidden",
        whiteSpace: "nowrap",
      }}
    >
      {/* The hints clip and what follows does not: Hide is the way out of this bar. */}
      <div className="flex min-w-0 flex-1 gap-[13px] overflow-hidden">
        {shown.map((binding) => (
          <span
            key={binding.id}
            className="flex flex-none items-center gap-1"
            data-testid={`key-hint-${binding.id}`}
          >
            <kbd>{formatChord(binding.keys)}</kbd>
            {binding.label}
          </span>
        ))}
      </div>

      {/* Named rather than linked. The reference sheet lists every binding and is one
          chord away, and a button here would be a second route to it sitting beside the
          key it exists to teach. The chord is looked up rather than written out: this
          bar is the one place a stale one would be a printed instruction. With the
          sheet unbound there is no key to name, so the sentence falls back to the other
          place every binding is listed. */}
      {dropped > 0 && (
        <span className="text-muted-foreground" style={{ flex: "none" }}>
          {referenceChord
            ? t("app.moreForAllOfThem", { dropped, referenceChord })
            : t("app.moreInSettingsUnderKeyboard", { dropped })}
        </span>
      )}

      <Button
        variant="outline"
        size="sm"
        data-testid="key-hints-hide"
        title={t("app.keyHints.hide")}
        onClick={() => useWorkspace.getState().setAppearance({ keyHints: false })}
      >{t("app.hide")}</Button>
    </div>
  );
}

/** Tokens and money a Thread has actually been observed reporting. */
export interface RailCost {
  /** Every token field the snapshot carried, added up. Null when it carried none. */
  tokens: number | null;
  /** Dollars, where the runtime priced the work. Null where it did not. */
  usd: number | null;
  /** The composition of `tokens`, one field per line, for the tooltip. */
  breakdown: string[];
}

/**
 * How many tokens and how much money, from the last `cost.updated` a Thread emitted.
 *
 * Evidence rather than configuration, which is why nothing here consults
 * `capabilities.cost_reporting`: a runtime that declares cost reporting and has
 * reported none has nothing to draw, and one that declares none but sends a snapshot
 * has been observed doing it. A declared capability is a promise; a snapshot is the
 * thing itself.
 *
 * `thread.completed` carries a final copy of the same snapshot and is deliberately not
 * read. Every adapter that fills one emits `cost.updated` first — `ingest_result` in
 * `claude/normalize.rs`, `TurnCompleted` in `codex/normalize.rs`, the end of the stream
 * in `local/mod.rs` — so reading both would only add a rule about which of two copies
 * wins, and a rail is a bad place to be answering that question.
 *
 * Narrowed by hand because an event payload is `Record<string, unknown>`. A snapshot
 * omits what the runtime did not report, so an absent field stays absent: it is not a
 * zero, and the difference is the whole of "where available".
 */
export function railCost(thread: ThreadView | null): RailCost | null {
  if (!thread) return null;
  // Backwards: the newest snapshot is the current one, and a Thread that has run for
  // an hour has one per turn behind it.
  let snapshot: Record<string, unknown> | null = null;
  for (let i = thread.events.length - 1; i >= 0; i--) {
    const event = thread.events[i];
    if (event?.payload.type !== "cost.updated") continue;
    const value = (event.payload as { snapshot?: unknown }).snapshot;
    if (value && typeof value === "object") snapshot = value as Record<string, unknown>;
    break;
  }
  if (!snapshot) return null;

  const number = (key: string): number | null => {
    const value = snapshot[key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };

  // The four token fields `CostSnapshot` carries, in the words the runtimes use for
  // them. Adding them up is sound because the four are disjoint by contract — the
  // contract is on `CostSnapshot` in `tervin-core`, and it is on the adapter rather
  // than on this reader precisely because the providers disagree: Anthropic reports
  // cache reads beside the input count, Codex reports them inside it, and
  // `codex::normalize` takes the cached prefix back out before filling these in. A
  // reader that tried to tell the two shapes apart from here would need to know which
  // runtime produced the snapshot, which is the coupling the event vocabulary exists
  // to remove. The breakdown goes in the tooltip because a single figure nobody can
  // decompose is a number the user has to take on trust.
  const fields: [string, string][] = [
    ["input_tokens", "input"],
    ["output_tokens", "output"],
    ["cache_read_tokens", t("app.cacheRead")],
    ["cache_write_tokens", t("app.cacheWrite")],
  ];
  let tokens: number | null = null;
  const breakdown: string[] = [];
  for (const [key, label] of fields) {
    const value = number(key);
    if (value === null) continue;
    tokens = (tokens ?? 0) + value;
    breakdown.push(`${value.toLocaleString()} ${label}`);
  }

  const usd = number("total_cost_usd");
  if (tokens === null && usd === null) return null;
  return { tokens, usd, breakdown };
}

/**
 * A token count at the width the rail has for one.
 *
 * Capped at five characters because this number updates in place while an agent
 * works: a raw `1048576` is seven digits and would shift every field beside it on
 * each message, which is the one thing a line of chrome must not do. Below a thousand
 * it is exact — a first turn that used 812 tokens should say so rather than round to
 * `0.8k` — and the tooltip carries the exact figures at every size.
 */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/**
 * The branch slot's tooltip, which the slot did not have until it could be truncated.
 *
 * Spec 20.14 gave every rail slot `.truncate`, and an ellipsis is only honest where the
 * whole value is reachable — `main ↑2 · rebase` cut to `main ↑2 …` would otherwise drop
 * the one word that says a rebase is half-finished. Sentences rather than the glyphs the
 * slot draws: `↑` and `↓` are a convention this tooltip is the only explanation of.
 */


/**
 * Money, to the cent.
 *
 * A non-zero cost that would round to `$0.00` is written `<$0.01` instead. Printing
 * zero for money that was actually spent is the one rounding error that reads as a
 * claim rather than as an approximation.
 */
export function formatUsd(n: number): string {
  if (n > 0 && n < 0.01) return "<$0.01";
  return `$${n.toFixed(2)}`;
}

/**
 * Longest clipboard payload shown in a request row, in characters.
 *
 * Enough to recognise a path, a token or a command — which is what makes the question
 * answerable rather than a guess — and short enough that a program writing a megabyte
 * does not push the workspace off the bottom of the window. The whole payload goes to
 * the clipboard on Allow; this is only what is drawn.
 */
const CLIPBOARD_PREVIEW_CHARS = 96;

/** One line of what a program wants to put on the clipboard. */
function clipboardPreview(text: string): string {
  // Control characters are replaced rather than dropped: a payload that is one long
  // escape sequence should look like something, not like an empty request.
  const flat = text.replace(/\p{Cc}/gu, " ");
  return flat.length > CLIPBOARD_PREVIEW_CHARS
    ? `${flat.slice(0, CLIPBOARD_PREVIEW_CHARS)}…`
    : flat;
}

/**
 * What Tervin would actually do with a selection target it does not have.
 *
 * OSC 52 can name `p`, the X primary selection, which macOS does not have at all.
 * Allowing one of those writes to the ordinary clipboard, which is not what the program
 * asked for — so the row says so instead of quietly substituting one for the other.
 * An empty target is the sequence's own default and is left unremarked.
 */
function clipboardTargetNote(selection: string): string | null {
  if (selection === "" || selection.includes("c")) return null;
  return t("app.theProgramNamedSelectionNot", { selection });
}

/**
 * What "this machine" is actually worth as a claim.
 *
 * The host is whatever OSC 7 reported, and `local` means *nothing said otherwise* — not
 * *observed to be here*. An `ssh` that a script started, or one typed into a shell with no
 * hook, emits OSC 52 through the tunnel and is not seen by Tervin, so it arrives looking
 * exactly like a local script. That matters most at the checkbox, because it is the
 * difference between a standing answer about this laptop and one that also covers
 * whatever that laptop is currently logged in to. Said here rather than buried in
 * Settings: this is where the answer is given.
 *
 * A named remote host needs no caveat — something reported it, which is the evidence. Nor does
 * an empty one, which the sentence above already calls a machine Tervin cannot name (#932).
 */
function clipboardHostCaveat(host: string): string | null {
  if (host !== "local") return null;
  return t("app.remote.noHost");
}

/**
 * A program's clipboard write, as a question with two answers.
 *
 * `remember` is component state rather than store state because it belongs to this row
 * on screen and to nothing else: it is read once, at the moment Allow is pressed, and a
 * request that is denied or disappears leaves nothing behind.
 */
export function ClipboardRequestRow({ request }: { request: ClipboardRequest }) {
  const answer = useWorkspace((s) => s.answerClipboardRequest);
  const [remember, setRemember] = useState(false);
  const where = describeHost(request.host);
  const targetNote = clipboardTargetNote(request.selection);
  const caveat = clipboardHostCaveat(request.host);

  return (
    <div
      data-testid="clipboard-request"
      className="flex min-w-0 items-center gap-2"
      style={{
        padding: "6px 13px",
        background: "var(--accent)",
        fontSize: "12px",
        gap: "6px",
        flexWrap: "wrap",
      }}
    >
      <span className="size-1.5 flex-none rounded-full bg-foreground" aria-hidden="true" />
      <span
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        style={{ textWrap: "pretty", minWidth: 240, gap: "4px" }}
      >
        <span>{t("app.aProgramOnAskedTo", { where, bytes: request.bytes })}{targetNote ? ` ${targetNote}` : ""}{" "}
          <code className="font-mono cursor-text select-text" data-testid="clipboard-preview">
            {clipboardPreview(request.text)}
          </code>
        </span>
        {caveat && <span className="text-[12px] text-muted-foreground">{caveat}</span>}
      </span>
      {request.host !== "" && (
        <label className="flex min-w-0 items-center gap-2" style={{ gap: "4px", cursor: "pointer" }}>
          <input
            type="checkbox"
            data-testid="clipboard-remember"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>{t("app.alwaysAllowFrom", { where })}</span>
        </label>
      )}
      {/* Neither button is styled as the expected one: this is a question about giving a
          program something, and a primary-coloured Allow is a recommendation Tervin is
          not in a position to make.

          Deny passes `false`, not `remember`. A ticked box and a pressed Deny contradict
          each other, and the contradiction is settled by the button — nobody grants a
          standing permission by refusing to use it. The store enforces the same rule on
          its own side; this is so the call site cannot be read the other way. */}
      <Button
        variant="outline"
        size="sm"
        data-testid="clipboard-deny"
        onClick={() => answer(request.id, false, false)}
      >{t("app.deny")}</Button>
      <Button
        variant="outline"
        size="sm"
        data-testid="clipboard-allow"
        onClick={() => answer(request.id, true, remember)}
      >{t("app.allow")}</Button>
    </div>
  );
}

// ------------------------------------------------------------------ actions

/**
 * A fresh pane, in the given directory or where `newPaneCwd` says.
 *
 * "Fresh shell" until terminal profiles existed, and it is still that when no default
 * profile is set. With one set it is that profile: its program, arguments, environment
 * and appearance, so `⌘T` and the `+` open the terminal the user said they wanted
 * rather than a bare login shell they then have to change.
 *
 * The directory is the caller's when it named one, and otherwise the focused pane's:
 * splitting a pane in `~/src` means there. So a route that makes a tab builds its pane
 * before `addTab`, while the pane it came from is still the focused one.
 */
function makePane(cwd?: string, place: NewPlace = "pane"): Pane {
  const state = useWorkspace.getState();
  const profile = defaultPaneFields(state);
  const folder = cwd ?? newPaneCwd(state, place);
  return {
    id: crypto.randomUUID(),
    title: "Shell",
    ...profile,
    cwd: folder,
    // Not under a directory the caller or the profile chose: that one was asked for by name.
    fallbackCwd: cwd || profile.cwd === folder ? undefined : state.environment?.project_root,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/**
 * A second pane running what an existing one runs.
 *
 * Built from the source record rather than through `makePane`, because a pane is more
 * than a directory. `program`, `args`, `env` and `remote` are what make it an SSH
 * session, a tmux attach or a Tier 3 agent pane, and a duplicate that
 * dropped them opened a local login shell labelled "Shell" — an action naming itself
 * duplicate and quietly giving you something else. `profileId` and the three appearance
 * fields travel for the same reason: a duplicate of a profile's pane that came back in
 * the workspace theme would be the same failure, seen rather than run into.
 *
 * What is left behind is left behind on purpose:
 *
 * - `threadId`, because a Thread is one agent session. Two panes attributed to it would
 *   have both panes' Blocks counted against the same Thread by `builder.set_thread`.
 * - `restoreKey`, which points at scrollback saved for a pane from the last run. A copy
 *   of it would have this pane adopt output no process of its own ever wrote.
 * - `backendId` and `attachId`, which name a session in the supervisor. One session
 *   belongs to one pane: a duplicate carrying either would try to take over the pane it
 *   was duplicated from, leaving two panes reading one shell and the original with
 *   nothing.
 * - `oscTitle`, `bell`, `exited` and `exitCode`, which describe a process that does not
 *   exist here yet. The new pane starts unnamed, unrung, and running.
 */
function duplicateOf(source: Pane): Pane {
  return {
    id: crypto.randomUUID(),
    title: source.title,
    cwd: source.cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    program: source.program,
    args: source.args,
    env: source.env,
    variableSet: source.variableSet,
    profileId: source.profileId,
    themeId: source.themeId,
    fontFamily: source.fontFamily,
    fontSize: source.fontSize,
    remote: source.remote,
    sshProfile: source.sshProfile,
    ...(source.content ? { content: source.content } : {}),
  };
}

/** A pane for one a saved session or a Reopen names, started the way that one was drawn. */
function paneFromSaved(saved: SavedPane): Pane {
  // Its own folder, which is what the project follows to reach the file.
  if (saved.content) return { ...contentPane(saved.content), title: saved.title, cwd: saved.cwd || "/", name: saved.name };
  return {
    ...makePane(saved.cwd || undefined),
    title: saved.title,
    // The name somebody typed on this pane, which is the person's rather than the
    // process's — so unlike `oscTitle` it comes back. A rename that survives until
    // the next launch and then quietly reverts is worse than no rename at all, which
    // is the argument `titlePinned` is restored under one line of the snapshot up.
    name: saved.name,
    // What the pane ran, from the snapshot rather than resolved again: a pane comes
    // back even after the profile that opened it was deleted.
    program: saved.program,
    args: saved.args,
    env: saved.env,
    variableSet: saved.variableSet,
    profileId: saved.profileId,
    // How it is drawn, decided again by the profile if it is still there. The
    // appearance follows the current configuration everywhere else — a theme
    // changed while panes are open repaints them — and a restored pane is a fresh
    // process, so pinning last week's colours to it would be the odd one out.
    //
    // Cleared first, because `makePane` above starts from the *default* profile and
    // `profileAppearance` only writes the keys this pane's own profile set. Without
    // the reset, an SSH pane that named no profile would come back painted in the
    // default's theme at the default's size — an appearance nothing about that pane
    // ever asked for — and a pane from a profile setting only a theme would keep the
    // default's font size underneath it.
    themeId: undefined,
    fontFamily: undefined,
    fontSize: undefined,
    ...profileAppearance(useWorkspace.getState().terminalProfiles, saved.profileId),
    remote: saved.remote,
    // No SSH profile: a banner's "launched from" is only what Tervin opened in this run,
    // and a session file is one any program run as the person can write (#151).
  };
}

/**
 * Close a tab, asking first when Tervin has something to say about what is in it.
 *
 * Closes outright when there is nothing to report, which is the common case: a tab of
 * idle prompts should not need a dialog to go away, and a confirmation that always
 * appears is one people learn to dismiss without reading.
 *
 * The two things worth asking about are different in kind, and the dialog keeps them
 * apart. A command seen start and not seen end is an observation. A pane running a shell
 * Tervin has no hook for is the absence of any observation at all — the correct thing to
 * say there is that it was not looked at, rather than a silence that reads as "nothing
 * is running".
 */
function requestCloseTab(tabId: string): void {
  requestCloseTabs([tabId]);
}

/** In an order of their own, because moving two panes about ends no more than was asked. */
const panesIn = (tab: Tab): string[] => (tab.root ? listPanes(tab.root).sort() : []);

/** Close several tabs with one question about all of them, or with none (#975). */
export function requestCloseTabs(tabIds: string[], after?: () => void): void {
  const s = useWorkspace.getState();
  const tabs = s.tabs.filter((t) => tabIds.includes(t.id));
  if (tabs.length === 0) return;

  const ends = tabs.map(whatEndsWith);
  const running = ends.flatMap((e) => e.running);
  const unobserved = [...new Set(ends.flatMap((e) => e.unobserved))];

  if (running.length === 0 && unobserved.length === 0) {
    for (const tab of tabs) {
      s.rememberClosed("tab", tab.id, serialisePane);
      endTab(useWorkspace, tab.id);
    }
    return after?.();
  }
  // The name on the strip, not the tab's own: a dialog that asked about "Shell" while
  // the tab in front of it read "build" would be asking about a different tab.
  const names = tabs.map((tab) => tabDisplayTitle(tab, s.panes));
  s.setPendingClose({
    scope: "tab",
    tabId: tabs[0]!.id,
    ...(tabs.length > 1 ? { tabIds: tabs.map((tab) => tab.id) } : {}),
    paneId: null,
    title: names.join(", "),
    panes: tabs.flatMap(panesIn),
    running,
    unobserved,
    ...(after ? { after } : {}),
  });
}

/**
 * The folder a colour given to this tab's folder is for: the one whose colour the tab wears, else
 * its pane's own. Null on another machine, whose folders are not this one's, and before a shell
 * has said where it is (#975).
 */
export function folderOf(tab: Tab): { folder: string; colour: TabColour | null } | null {
  const pane = useWorkspace.getState().panes[tab.activePaneId ?? ""];
  if (!pane?.cwd.startsWith("/") || pane.remote) return null;
  return folderColourAt(useFolderColours.getState(), pane.cwd) ?? { folder: pane.cwd, colour: null };
}

export function colourFolder(folder: string, colour: TabColour | null): void {
  void setFolderColour(folder, colour).catch((e) =>
    useWorkspace.getState().pushNotice(t("app.notice.folderColour", { reason: describeError(e) })),
  );
}

/** The tabs Close others closes: all but the ones named and the ones pinned (#975). */
function otherTabs(kept: string[]): string[] {
  return stripTabs(useWorkspace.getState()).flatMap((t) => (t.pinned || kept.includes(t.id) ? [] : [t.id]));
}

export function closeOtherTabs(kept: string[]): void {
  const s = useWorkspace.getState();
  // First, or closing the tab in front would bring the strip's first one forward instead.
  if (!kept.includes(frontTab(s)?.id ?? "")) s.setActiveTab(kept[0]!);
  requestCloseTabs(otherTabs(kept));
}

/** What closing a tab would end that Tervin saw running, and why it could not see the rest. */
function whatEndsWith(tab: Tab): { running: string[]; unobserved: string[] } {
  const s = useWorkspace.getState();
  const paneIds = tab.root ? listPanes(tab.root) : [];
  return {
    running: runningInPanes(s, paneIds).map((r) => r.command),
    // Deduplicated: four panes on the same hookless shell is one fact about the tab, and
    // saying it four times makes the dialog look like it found four problems.
    unobserved: [
      ...new Set(
        paneIds
          .map(paneObservability)
          .flatMap((o) => (o.kind === "unobserved" ? [o.reason] : [])),
      ),
    ],
  };
}

/**
 * Open a layout in place of the tab in front (spec 051, US7 AS4; Q4), asking first.
 *
 * Always asks, unlike `requestCloseTab`: the person chose a layout, not to end the shells
 * in front of them, and the question is the only place that says which shells those are.
 * It is `requestCloseTab`'s question with the layout named and every shell listed, and
 * nothing ends until it is answered. With no tab in front there is nothing to replace, and
 * the layout opens as it would beside.
 */
export function requestReplaceTab(config: LaunchConfiguration): void {
  const s = useWorkspace.getState();
  const tab = frontTab(s);
  // A template opens after its questions, which may be answered with Cancel: it opens beside.
  if (!tab?.root || asksFirst(config)) {
    s.openLayout(config);
    return;
  }
  s.setPendingClose({
    scope: "tab",
    tabId: tab.id,
    paneId: null,
    title: tabDisplayTitle(tab, s.panes),
    panes: panesIn(tab),
    ...whatEndsWith(tab),
    replaceWith: {
      config,
      // Named as `requestClosePane` names a pane, so the two questions agree.
      shells: listPanes(tab.root).flatMap((id) => {
        const pane = s.panes[id];
        return pane?.content ? [] : [pane?.name ?? pane?.oscTitle ?? pane?.title ?? t("app.aShell")];
      }),
    },
  });
}

/**
 * Close one pane, asking first when something is running in it or cannot be seen.
 *
 * The same question `requestCloseTab` asks, over one pane instead of a tab's worth,
 * and it exists because ⌘W did not ask it. A pane with `cargo build` in it was removed
 * on the keystroke, the PTY closed with it, and nothing was said. ⌘⇧W, which takes the
 * whole tab, has always confirmed, so the gesture that destroys less was the one that
 * destroyed it silently and it is also the one people press far more often.
 *
 * Unobserved counts here for the same reason it counts for a tab: a pane with no shell
 * integration cannot report that anything is running, and "nothing seen" is not
 * "nothing there". Saying so is what stops the quiet answer being read as a safe one.
 */
function requestClosePane(paneId: string, after?: () => void): void {
  const s = useWorkspace.getState();
  const pane = s.panes[paneId];
  if (!pane) return;

  const running = runningInPanes(s, [paneId]).map((r) => r.command);
  const observability = paneObservability(paneId);
  const unobserved = observability.kind === "unobserved" ? [observability.reason] : [];

  if (running.length === 0 && unobserved.length === 0) {
    s.rememberClosed("pane", paneId, serialisePane);
    endPane(useWorkspace, paneId);
    return after?.();
  }

  const tabId = s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId))?.id ?? "";
  s.setPendingClose({
    scope: "pane",
    tabId,
    paneId,
    // The pane's own name if it has one, then whatever its program last called itself,
    // and a plain word if neither. A dialog headed "Close ''?" names nothing.
    title: pane.name ?? pane.oscTitle ?? pane.title ?? t("app.thisPane"),
    running,
    unobserved,
    ...(after ? { after } : {}),
  });
}

/** Undo or redo the last change to how the panes stand (#986): the chord and the palette's rows. */
export function stepPaneLayout(forward: boolean): void {
  useWorkspace.getState().setSurface("terminal");
  stepLayout(useWorkspace, forward, {
    closePane: requestClosePane,
    closeTab: (tabId, after) => requestCloseTabs([tabId], after),
    freshPane: (cwd, content) => (content ? contentPane(content) : makePane(cwd)),
    reopen: paneFromSaved,
  });
}

/** A tab with one new terminal in it, or a tmux window where the pane in front mirrors one. */
function openTerminalTab(): void {
  if (newTmuxTab(useWorkspace)) return;
  const s = useWorkspace.getState();
  const fresh = makePane(undefined, "tab");
  s.addTab();
  s.addPane(fresh);
}

/** What a new terminal opens in, by the setting that `+` and `terminal.new` share (#951). */
const NEW_TERMINAL = {
  tab: { action: "tab.new", get label() { return t("app.newTab"); } },
  pane: { action: "pane.new", get label() { return t("app.newPane"); } },
  window: { action: "window.new", get label() { return t("app.newWindow"); } },
} as const;

/**
 * What dispatching an action did.
 *
 * Three answers rather than a bool, because two callers need two different halves.
 * `held` is a keystroke consumed with nothing done — ⌘W with no pane — which a stock
 * binding treats exactly as `done`: the chord is bound, and letting it through would
 * send it into whatever is running. A performable binding reads `held` as its cue to
 * let the key fall through instead, which is the flag's whole meaning. `unhandled` is
 * a keystroke that was never Tervin's.
 *
 * Only the actions in `PERFORMABLE_ACTIONS` ever answer `held`; the rest answer `done`
 * for their no-op branches as they always did, because most cannot say cheaply whether
 * anything happened and a guessed `held` would drop keystrokes into the shell.
 */
export type ActionOutcome = "done" | "held" | "unhandled";

/**
 * Run a keymap action.
 *
 * Returns whether it was handled. An unhandled action falls through to the
 * program in the pane, which is what keeps vim, emacs and readline working.
 *
 * Exported for the palette, which offers a row for every bound action it does not
 * already have an entry of its own for — twenty-one of them, from Close pane to Next
 * block, which until now existed only as chords. The row calls this rather than
 * repeating the branch beside it: a second dispatcher would be free to close a pane
 * differently from the way ⌘W closes one, and the bool is what the palette reads to
 * tell a decline from a done thing, exactly as the window handler does.
 */
export function runAction(action: string, pane: string | null, arg?: string): boolean {
  return dispatchAction(action, pane, arg, false) !== "unhandled";
}

/**
 * Dispatch a resolved binding and say whether its keystroke is consumed.
 *
 * A stock binding consumes whenever the action is handled at all — `runAction`'s
 * contract, unchanged. A performable one consumes only when something happened. One with
 * several actions does each in turn, in the pane that has the keyboard by then, and consumes
 * when any of them would.
 */
function dispatchBinding(binding: KeyBinding, pane: string | null): boolean {
  const performable = binding.performable === true;
  const consumed = (outcome: ActionOutcome) => (performable ? outcome === "done" : outcome !== "unhandled");
  let any = consumed(dispatchAction(binding.action ?? binding.id, pane, binding.arg, performable));
  for (const { action, arg } of binding.also ?? []) {
    const { tabs, activeTabId } = useWorkspace.getState();
    const now = tabs.find((tab) => tab.id === activeTabId)?.activePaneId ?? null;
    any = consumed(dispatchAction(action, now, arg, performable)) || any;
  }
  return any;
}

/** The tree's own move or resize first; where it has none that way, the box it stands in (#930). */
function reshapeOrNudge(act: "move" | "resize", dir: PaneDirection): void {
  const root = () => {
    const s = useWorkspace.getState();
    return s.tabs.find((tab) => tab.id === s.activeTabId)?.root;
  };
  const before = root();
  const s = useWorkspace.getState();
  if (act === "move") s.movePaneToward(dir);
  else s.resizeFocusedToward(dir);
  if (root() === before) nudge(useWorkspace, act, dir);
}

/** The actions about a shell, its grid or its commands, which a pane that is no terminal has none of. */
const NEEDS_TERMINAL =
  /^(terminal\.(sendText|hints|clear|copyJoined|showCovered|mouse|selectAll)|completion\.open|scrollback\.vi|block\.|bookmark\.)/;

/**
 * The one dispatcher, distinguishing `held` where a performable binding can ask.
 *
 * `performable` is passed in rather than read back out of the binding, because the
 * no-op branches use it to stay quiet: their notices exist to explain a consumed
 * keystroke that visibly did nothing, and under a performable binding the keystroke
 * visibly reaches the program instead — a sentence claiming nothing happened would be
 * describing a key the user just watched land.
 */
export function dispatchAction(
  action: string,
  pane: string | null,
  arg: string | undefined,
  performable: boolean,
): ActionOutcome {
  const s = useWorkspace.getState();

  // Switched off for this project, so the key is the program's.
  if (isOff(action)) return "unhandled";

  // The surface moves, answered from the one list before the switch rather than as a case
  // each inside it. Written out, the pair that has to agree, the action id and the surface
  // it moves to, was a copied line away from disagreeing, and that is the defect the
  // one-list rule exists to stop.
  const moveTo = SURFACES.find((entry) => `surface.${entry.id}` === action);
  if (moveTo) {
    s.setSurface(moveTo.id);
    return "done";
  }

  const shows = s.panes[pane ?? ""]?.content?.kind;
  if (shows) {
    if (action === "search.open" && s.surface !== "settings") {
      s.setSurface("terminal");
      if (shows === "thread") s.pushNotice(t("threadPane.noFind"));
      else if (shows === "page") s.pushNotice(t("pagePane.noFind"));
      else if (!openFind(document.querySelector(`[data-pane="${pane}"]`))) s.pushNotice(t("filePane.noFind"));
      return "done";
    }
    // Consumed and said, as each of these says it of a pane that has no shell yet. Not for a
    // performable binding, whose key is then the editor's.
    if (NEEDS_TERMINAL.test(action)) {
      if (!performable) s.pushNotice(t(`${shows}Pane.notTerminal`));
      return "held";
    }
  }

  switch (action) {
    case "terminal.new":
      // Not `tab.new`, which opens what Settings says: this one is always a terminal (#982).
      if (s.appearance.newButtonAction === "tab") {
        s.setSurface("terminal");
        openTerminalTab();
        return "done";
      }
      return dispatchAction(NEW_TERMINAL[s.appearance.newButtonAction].action, pane, arg, performable);
    case "window.new":
      newWindow();
      return "done";
    case "pane.new":
      s.setSurface("terminal");
      s.addPane(makePane());
      return "done";
    case "tab.new":
      s.setSurface("terminal");
      // A tab, and a pane inside it, because a tab with no pane is not a usable thing:
      // `addTab` sets `root: null` and it is `addPane` that fills it. This case used to
      // share the arm above, so the binding labelled "New tab" made a pane in the tab
      // that was already open, and the one action in the keymap that could produce a tab
      // never did. `addTab` had no caller in `runAction` at all while `tab.close` closed
      // a real tab, so the pair was asymmetric in the direction that loses work: ⌘⇧N put
      // a second pane beside yours and ⌘⇧W closed both. ⌘T since spec 051, where it was
      // New pane's.
      //
      // `newButtonAction` is not read here: this is the binding named "New tab", so it
      // makes a tab whatever `terminal.new` above is set to open.
      if (!openChosenTab(openTerminalTab)) openTerminalTab();
      return "done";
    case "tab.worktree":
      openWorktreeTab();
      return "done";
    case "pane.split.right":
      s.setSurface("terminal");
      s.splitFocusedPane("row", makePane());
      return "done";
    case "pane.split.down":
      s.setSurface("terminal");
      s.splitFocusedPane("column", makePane());
      return "done";
    // Held with nothing to close as well, because there is no shell to hand ⌘W to
    // either — and then, for a stock binding, it says so. The consumed keystroke
    // answers "was there a binding", never "did anything happen", and the palette
    // offers this as a row: a row somebody read and pressed that changes nothing and
    // says nothing is the silent disabled control `docs/DESIGN.md` rejects by name.
    // `held` is what lets a performable binding choose the other trade.
    case "pane.close":
      if (pane) {
        // Asked rather than done, when there is something to ask about. `requestClosePane`
        // removes the pane outright when nothing is running and the pane can be seen,
        // which is the ordinary press and is unchanged.
        requestClosePane(pane);
        return "done";
      }
      if (!performable) s.pushNotice(t("app.notice.noPaneToClose"));
      return "held";
    // The tab and everything in it, which ⌘W above cannot express: it removes one pane,
    // and a tab with panes left keeps them. Held even when there is no tab to close,
    // and saying so for the same reason ⌘W says it.
    // A tab or pane closed in the last minute, as a new shell under its old output (#563).
    case "tab.reopen":
      s.setSurface("terminal");
      if (s.reopenClosed(paneFromSaved)) return "done";
      s.pushNotice(t("app.notice.nothingToReopen"));
      return "held";
    case "tab.close": {
      // The strip's selected tab, whatever floats over it or is docked beside it has the keyboard.
      const front = frontTab(s);
      if (front) {
        requestCloseTab(front.id);
        return "done";
      }
      if (!performable) s.pushNotice(t("app.notice.noTabToClose"));
      return "held";
    }
    // The tab moves and the selection stays on it, so pressing ⌘⌥→ three times moves one
    // tab three places. Acting on the tab at the new index instead would move a different
    // tab on every press, which looks like a shuffle rather than a move.
    //
    // Held at either end as well, for the reason ⇧⌘W is held with no tab: the chord
    // is bound, and a bound chord that sometimes reaches the shell instead sends ⌘⌥→ into
    // whatever is running there, which is not a better answer than doing nothing. No
    // notice at the ends — the strip is on screen and the tab visibly staying put is
    // the whole answer — so `performable` decides nothing extra here.
    case "tab.move.prev":
    case "tab.move.next": {
      const strip = stripTabs(s);
      const front = frontTab(s)?.id;
      const index = strip.findIndex((t) => t.id === front);
      // The tabs picked with it go as one block, one place past the end of it nearest the way they
      // are going (#975).
      const together = front ? actingOn(front) : [];
      if (together.length > 1) {
        const at = together.map((id) => s.tabs.findIndex((t) => t.id === id));
        s.moveTabs(together, action === "tab.move.next" ? Math.max(...at) + 2 : Math.min(...at) - 1);
        return "done";
      }
      const target = index + (action === "tab.move.next" ? 1 : -1);
      if (index < 0 || !strip[target]) return "held";
      s.moveTab(front!, s.tabs.indexOf(strip[target]));
      return "done";
    }
    // The tab beside the selected one, wrapping at either end as iTerm2's, Ghostty's and
    // Warp's ⇧⌘] and ⇧⌘[ do. Selected, not moved; on the terminal surface, because the
    // strip lives there and `tab.goto` below switches for the same reason.
    case "tab.next":
    case "tab.prev": {
      const strip = stripTabs(s);
      const count = strip.length;
      if (count === 0) return "done";
      const front = frontTab(s)?.id;
      const index = strip.findIndex((t) => t.id === front);
      const step = action === "tab.next" ? 1 : -1;
      const from = index < 0 ? (step > 0 ? -1 : 0) : index;
      s.setSurface("terminal");
      s.setActiveTab(strip[(from + step + count) % count]!.id);
      return "done";
    }
    case "tab.cycle.next":
    case "tab.cycle.prev":
      cycleTab(action === "tab.cycle.next" ? 1 : -1);
      return "done";
    // The tab at a position on the strip, counted from 1 in strip order — the argument
    // a user-authored binding carries, since no stock row could name one. The surfaces
    // own ⌘1–7, so without this no tab has a numbered chord at all.
    case "tab.goto": {
      const position = Number(arg);
      const strip = stripTabs(s);
      const tab = Number.isInteger(position) && position >= 1 ? strip[position - 1] : undefined;
      if (!tab) {
        if (!performable) {
          s.pushNotice(
            t("app.noTabToGoTo", { arg: arg ?? "", n: strip.length }),
          );
        }
        return "held";
      }
      // The strip lives on the terminal surface, so arriving switches there — ⌘F's
      // reasoning one row up: a tab brought forward where nobody is looking is an
      // answer nobody can see. A tab that is already active still answers `done`,
      // because the state the binding names is in force and on screen.
      s.setSurface("terminal");
      s.setActiveTab(tab.id);
      return "done";
    }
    // The other argument-carrying case: the bytes a binding authored, sent through
    // `submitToPane`, the write that keeps line breaks. Nothing here appends a carriage
    // return; a binding that submits is one whose author wrote the \r themselves,
    // consent given in the binding, and `steprunner.ts` stays the only thing in ui/src
    // that adds one.
    case "terminal.sendText": {
      const reading = parseSendText(arg ?? "");
      if ("refusal" in reading) {
        // The composer refuses this before it is stored, but a stored row can be
        // edited by hand — and a chord that consumed a keystroke over an unreadable
        // argument in silence would be the control DESIGN.md rejects by name.
        if (!performable) s.pushNotice(reading.refusal);
        return "held";
      }
      // The pane refuses typing while it draws an approval, and a chord's bytes are typing:
      // `y\r` would answer the agent's own prompt under the card.
      if (pane && paneHoldsApproval(s, pane)) {
        if (!performable) s.pushNotice(t("approvalCard.keysHeld"));
        return "held";
      }
      if (!pane || !submitToPane(pane, reading.text)) {
        if (!performable) {
          s.pushNotice(
            pane === null
              ? t("app.notice.noPaneForText")
              : t("app.notice.noShellForText"),
          );
        }
        return "held";
      }
      // The pane the bytes just landed in is put on screen, for the reason ⌘T
      // switches: text written where nobody is looking is an answer nobody can see.
      s.setSurface("terminal");
      return "done";
    }
    case "pane.focus.next":
      s.focusAdjacentPane(true);
      return "done";
    case "pane.focus.prev":
      s.focusAdjacentPane(false);
      return "done";
    // By direction. Consumed at the edge of the tab as well, for the reason Move tab is
    // consumed at the end of the strip: a program has no use for ⌥⌘ and an arrow, and the
    // focus line staying where it is, is the answer.
    case "pane.focus.left":
    case "pane.focus.right":
    case "pane.focus.up":
    case "pane.focus.down": {
      const dir = action.slice("pane.focus.".length) as PaneDirection;
      const from = s.tabs;
      s.focusPaneToward(dir);
      // Past the edge of the tab is what is docked there.
      if (useWorkspace.getState().tabs === from) stepOut(useWorkspace, dir);
      return "done";
    }
    case "pane.focus.beside":
      focusBeside(useWorkspace);
      return "done";
    case "pane.float":
      if (pane) toggleFloat(useWorkspace, pane);
      return "done";
    case "pane.dock.left":
    case "pane.dock.right":
    case "pane.dock.bottom":
      if (pane) toggleDock(useWorkspace, pane, action.slice("pane.dock.".length) as DockSide);
      return "done";
    case "pane.tab.new":
      if (pane) newInnerTab(useWorkspace, pane, makePane());
      return "done";
    case "pane.tab.join":
      if (pane) joinNeighbour(useWorkspace, pane);
      return "done";
    case "pane.tab.leave":
      if (pane) leaveInnerTabs(useWorkspace, pane);
      return "done";
    case "space.new":
      newSpace(useWorkspace, makePane());
      return "done";
    case "space.next":
    case "space.prev":
      stepSpace(useWorkspace, action === "space.next" ? 1 : -1);
      return "done";
    // Consumed when no divider runs that way too, and for the same reason.
    case "pane.resize.left":
    case "pane.resize.right":
    case "pane.resize.up":
    case "pane.resize.down":
      reshapeOrNudge("resize", action.slice("pane.resize.".length) as PaneDirection);
      return "done";
    // Held when there is nothing to step to, and said: the chord is bound, and the shell reads no ⌘Z.
    case "pane.undo":
    case "pane.redo":
      stepPaneLayout(action === "pane.redo");
      return "done";
    case "pane.equalize":
      s.equalizeTab();
      return "done";
    // A swap with the neighbour, consumed at the edge as focus by direction is.
    case "pane.move.left":
    case "pane.move.right":
    case "pane.move.up":
    case "pane.move.down":
      reshapeOrNudge("move", action.slice("pane.move.".length) as PaneDirection);
      return "done";
    case "pane.focus.waiting": {
      const next = nextPaneWantingYou(s);
      // Declined by saying so rather than passed to the shell: ⌥⌘U means nothing to a
      // program, and a chord that did nothing in silence is the control DESIGN.md rejects.
      if (!next) {
        s.pushNotice(t("app.notice.noPaneWaiting"));
        return "done";
      }
      s.setActivePane(next);
      s.setSurface("terminal");
      return "done";
    }
    case "pane.swap":
      s.swapFocusedPane();
      return "done";
    case "pane.zoom":
      s.toggleZoom();
      return "done";
    case "pane.duplicate": {
      const current = pane ? s.panes[pane] : undefined;
      // Nothing focused is nothing to duplicate, and the alternative — a fresh shell in
      // the project root — is ⌘T wearing this chord's name. Declined rather than done
      // silently; with no pane there is no program the key could have reached anyway,
      // so falling through costs nothing.
      if (!current) return "unhandled";
      // Without the command that reached the host, what would start is a shell on this machine
      // wearing the host's name.
      if (current.remote && !current.program) {
        s.pushNotice(t("pane.duplicate.noCommand"));
        return "done";
      }
      s.splitFocusedPane("row", duplicateOf(current));
      return "done";
    }
    // The pane keeps its shell, its scrollback and its Blocks; only where it is drawn
    // changes. Handled even when the store declines — it declines by saying why, and a
    // chord that sometimes reached the shell instead would send ⌥⌘T into whatever is
    // running there.
    case "pane.detach":
      if (pane) s.detachPane(pane);
      return "done";
    case "pane.window":
      if (pane) void sendToWindow([{ paneId: pane }], null);
      return "done";
    case "tab.window":
      {
        // The strip's tab, also while a pane that floats over it has the keyboard.
        const tab = frontTab(s);
        if (tab) void sendToWindow([{ tabId: tab.id }], null);
      }
      return "done";

    // Deselects rather than creating anything. A Thread exists once it is started
    // with a prompt, so this puts the composer back into the state where sending
    // starts one — and it works while another Thread is running, which was the
    // part that had no route at all.
    case "thread.new":
      s.startNewThread();
      s.setSurface("agents");
      return "done";

    // ⌘K, and ⌘P beside it under its own id for the reason `keymap.ts` gives: the pill
    // in the top bar draws a ⌘K cap, and the chord people already have keeps working.
    case "palette.open":
    case "palette.open.previous":
      s.setPalette(true);
      return "done";
    case "search.open":
      // On Settings the key searches Settings (#985), which has a field of its own.
      if (s.surface === "settings") {
        document.querySelector<HTMLElement>('[data-testid="settings-search"]')?.focus();
        return "done";
      }
      s.setSurface("terminal");
      s.setSearch(true);
      return "done";
    // No surface switch, unlike ⌘F above, and the difference is the whole distinction
    // between the two: find-in-terminal acts on a pane, so it has to put that pane on
    // screen first. This searches what was stored, from wherever you are, and moving the
    // workspace to open it would throw away the thing you were looking at.
    case "search.everywhere":
      s.setUniversalSearch(true);
      return "done";
    case "keybindings.reference":
      s.setReference(true);
      return "done";
    case "overlay.close": {
      s.setPalette(false);
      s.setSearch(false);
      // Universal search, and this is the only place it can be answered: this handler
      // runs on `window` in capture and consumes the key, so an Escape branch inside the
      // overlay's own query field would never be reached.
      s.setUniversalSearch(false);
      // Settings is not answered here any more: it is a surface, and Escape does not
      // leave a surface any more than it leaves the terminal.
      s.setReference(false);
      if (s.welcomeOpen) closeWelcome();
      // The profile menu is in `overlayOpen` too, and Escape is the only way out of it
      // that does not need the mouse.
      s.setProfileMenu(false);
      // The completion menu, for the same reason and one more: it holds the keyboard,
      // so this handler answers Escape before the panel's own listener ever sees it.
      s.setCompletionMenu(null);
      // Paste history, and this is the only place it can be: this handler runs on
      // `window` in capture and consumes the key, so an Escape branch inside the
      // overlay's own filter box would never be reached.
      s.setPasteHistory(false);
      // Workflows, for the same reason and with one of its own: its first screen is a
      // list with no text field in it, so there is nothing else Escape could reach.
      // Closing it does not stop a run — a step already submitted is running in a shell
      // Tervin does not control, and the rail carries where the sequence got to.
      s.setWorkflowsOpen(false);
      // Notebooks. It *does* have text fields — prose and commands are edited in
      // textareas — and Escape still closes the panel from here rather than inside them,
      // because the panel writes only through Save: nothing is lost that the file had.
      s.setNotebooksOpen(false);
      // The document viewer, for the same reason as Workflows: it has no text field
      // of its own, so this handler is the only thing Escape could reach in it.
      s.setMarkdownFile(null);
      // The project-directory panel, which has no text field either — one button, and a
      // list of command lines to read before pressing it. Left out, Escape was resolved
      // here, consumed here, and closed nothing: the panel stayed on screen with the
      // terminal underneath still muted, because `overlayOpen` counts it.
      s.setWorkspaceDirOpen(false);
      // The four below had exactly the defect the line above describes, and the comment
      // it carries is the reason they are worth naming rather than appending quietly:
      // this has now happened five times, each fix a line, with nothing holding the pair
      // together. `app.escape.dom.test.tsx` reads the fields out of `overlayOpen` itself
      // and drives every one of them, so the sixth is a failing test instead.
      //
      // The directory jump, reported from the running app: ⌘J opens it, the keyboard
      // moves into its query field, and Escape did nothing at all. Its own `onKeyDown`
      // has an Escape arm which cannot fire, because this handler is on `window` in
      // capture and consumes the key first.
      s.setDirectoryJump(false);
      // Command history, which is the same shape: a filter box over a list.
      s.setCommandHistory(false);
      s.setDescribeCommand(false);
      dismissCommandFile();
      // A template whose questions are open: nothing of it is there yet, so there is nothing to undo.
      useWorkspace.setState({ tabTemplate: null });
      // Saved commands, and connections, which have no text field of their own and so
      // had nothing else Escape could have reached even in principle.
      s.setSavedCommands(false);
      s.setSavedPrompts(false);
      s.setWebPage(false);
      useWorkspace.setState({ hostText: null, keptSignIns: null });
      s.setConnections(false);
      // Escape is the cancel. Left out, the close question would keep `overlayOpen`
      // true — the terminal has given up the keyboard, so the one key that reliably
      // dismisses a dialog would be consumed here and do nothing.
      s.setPendingClose(null);
      // The question before a covered value is copied (#981). Escape is a no.
      s.pendingCopy?.(false);
      return "done";
    }

    // ⌘, lands on the Settings surface, and so does ⌘5 through `surface.settings`
    // above. Two action ids rather than one row with two chords, because a binding is
    // listed, rebindable and resettable by its id: one row carrying both would be a
    // rebind that moved two chords and put back one.
    case "settings.open":
      s.setSurface("settings");
      return "done";

    case "commands.history":
      s.setCommandHistory(true);
      return "done";
    case "commands.describe":
      s.setDescribeCommand(true);
      return "done";
    case "commands.saved":
      s.setSavedCommands(true);
      return "done";
    // Opened whether or not the list is on and whether or not it has anything in it. The
    // overlay says which of those it is; a chord that quietly did nothing would leave a
    // user pressing it again, and the case worth hearing about — the setting is off, so
    // nothing is being kept — is exactly the one where nothing appears.
    case "paste.history":
      s.setPasteHistory(true);
      return "done";
    case "dictation.toggle":
      toggleDictation(dictationTarget(document.activeElement, pane));
      return "done";
    case "directory.jump":
      s.setDirectoryJump(true);
      return "done";
    // The command line is read here rather than in the menu, and read *now*: the menu
    // answers a question about what was on the prompt when the key was pressed, and a
    // byte arriving from the shell a moment later must not change it underneath.
    //
    // Declined only when there is no pane, which is the one case where the chord has
    // something else to reach. With a pane it is always handled, and the menu says
    // which of the three reasons it has nothing — a chord that quietly did nothing in
    // exactly the panes where the reason is worth hearing is the silent disabled
    // control `docs/DESIGN.md` rejects by name.
    case "completion.open": {
      if (!pane) return "unhandled";
      // A set-up shell inside the pane's own says itself what its line is (#1033). Not in tmux,
      // where another client's typing is not seen: the host refuses it.
      const far = s.panes[pane]?.tmuxCc ? undefined : setUpShell(backendPaneId(pane));
      s.setCompletionMenu({
        paneId: pane,
        far,
        line: far ? null : lineToComplete(pane),
        // The pane's own directory, not the project's: `git checkout ` completes to the
        // branches of the repository it was asked from.
        cwd: s.panes[pane]?.cwd ?? null,
      });
      return "done";
    }
    case "connections.open":
      // Previously switched surface, which quietly meant the Connections panel, SSH
      // hosts and tmux sessions, was written and never reachable.
      s.setConnections(true);
      return "done";
    // Handled either way, including on the surface where it refuses: the store says
    // why, and a chord that fell through instead would send ⌘B into whatever is running
    // in the pane on exactly the surface where the user was told nothing.
    // ⌘B pins the Agents panel (spec 048 T066); the context inspector opens from its
    // palette row. Pinning brings the Terminal on screen, where the panel is drawn, and a
    // window too narrow to hold it says so rather than keeping a pin nobody can see.
    case "inspector.toggle": {
      const pin = !s.agentsPanelPinned;
      if (pin) s.setSurface("terminal");
      s.setAgentsPanel(pin);
      if (pin && s.agentsPanelForceClosed) s.pushNotice(t("agents.pinned.narrow"));
      return "done";
    }
    // The column is drawn inside the terminal surface, so revealing it starts by
    // putting that surface on screen — ⌘F's reasoning one zone over: a column arriving
    // where nobody is looking is an answer nobody can see. Hiding it switches nothing,
    // the way switching broadcast off below moves nothing: there is no arrival to show.
    case "explorer.toggle": {
      const visible = s.appearance.explorerVisible;
      if (!visible) s.setSurface("terminal");
      s.setAppearance({ explorerVisible: !visible });
      return "done";
    }
    case "tabstrip.toggle":
      s.setSurface("terminal");
      s.setAppearance({ tabStripHidden: !s.appearance.tabStripHidden });
      return "done";
    // Handled whatever the store decides, including the refusal. The chord's whole job
    // while the mode is on is to switch it off, and one that sometimes fell through to
    // the shell instead would send ⌥⌘B into whatever is running there — in every pane at
    // once, which is the one place a stray keystroke is multiplied rather than absorbed.
    // The store says on the rail what happened; nothing is decided here.
    case "input.broadcast":
      // Switching it on brings the panes back on screen. The marks each member draws are
      // the whole of the safety here, and a mode switched on from a surface that is not
      // showing them would be a mode with no indicator at all. Switching it off moves
      // nothing: the panes it covered have stopped being special.
      if (!s.broadcast) s.setSurface("terminal");
      s.toggleBroadcast();
      return "done";

    case "agent.stop": {
      // The conversation in front of the person where one is, and never another agent (#1029). The
      // composer under the panes is about the Thread selected there.
      const shown = s.surface === "terminal" ? conversationOf(s.panes[pane ?? ""]?.content) : undefined;
      const stops =
        shown && !document.activeElement?.closest("[data-testid=composer]") ? shown : s.activeThreadId;
      // Both halves say something, and the failing half used to say nothing at all.
      // ⌘. is a chord: pressed, released, and believed. A refusal swallowed here left
      // the turn running with the person who stopped it certain that they had, and no
      // event anywhere corrects that — an interrupt that never reached the runtime
      // produces none.
      if (stops)
        void api
          .threadInterrupt(stops)
          .catch((e) =>
            s.pushNotice(
              t("app.theTurnWasNotInterrupted", { reason: describeError(e) }),
            ),
          );
      // Said rather than left as nothing happening, the way `block.prev` below says it.
      // The action is answered either way — a false here would send ⌘. to whatever is
      // running in the pane — so with no Thread selected the sentence is the only thing
      // that separates "the turn was interrupted" from "there was no turn". It matters
      // more now that this is a palette row as well as a chord: a row that could be
      // pressed and change nothing is the silent disabled control `docs/DESIGN.md`
      // rejects, and pressing one is deliberate in a way a stray chord is not.
      else s.pushNotice(t("app.notice.noThreadToInterrupt"));
      return "done";
    }
    case "approval.deny": {
      // Read from where the keyboard is, not from `pane`: a custom chord pressed in a
      // composer, or a palette row, must not answer the active pane's request unseen.
      const request = keyedApproval(document.activeElement, s);
      if (!request) return "unhandled";
      void s.resolveApproval(request.id, { outcome: "deny", reason: "Denied by the user." });
      return "done";
    }
    // No action approves: allowing takes a press on the card (the owner, 2026-12-10).
    case "agent.profile":
      // The menu the key cap is drawn in, not Settings. Toggled rather than opened, so
      // the chord that summons it also dismisses it.
      //
      // The menu hangs from the default-agent chip, which the composer draws while the
      // menu is open (spec 048 took it out of the tab band), so the surface is shown first: a menu
      // opened on a surface nobody is looking at would take the keyboard and draw nothing.
      if (!s.profileMenuOpen) s.setSurface("terminal");
      s.setProfileMenu(!s.profileMenuOpen);
      return "done";

    // A toggle, because the chord is a way out of the mode as well as the way in — the
    // other being Escape. Handled either way, including the refusal: the pane says why it
    // declined, and a chord that fell through to the shell instead would send ⇧⌘Space
    // into whatever is running there.
    // Labels over every link, path and hash on screen (#565). Toggles, as vi-mode does.
    case "terminal.hints": {
      if (!pane) return "unhandled";
      const outcome = toggleHints(pane);
      if (outcome.kind === "refused") s.pushNotice(outcome.reason);
      return "done";
    }
    // The program's while no field is drawn, which is always with the setting off.
    case "terminal.commandField":
      return pane && toggleCommandField(pane) ? "done" : "unhandled";
    case "suggestion.word":
      return pane && takeSuggestedWord(pane) ? "done" : "unhandled";
    case "suggestion.ignore":
      return pane && ignoreSuggested(pane) ? "done" : "unhandled";
    case "scrollback.vi": {
      if (!pane) return "unhandled";
      const outcome = toggleScrollback(pane);
      // Said rather than left as nothing happening. The alternate screen is the case that
      // matters: `vim` is running, the chord looks broken, and the reason is that there is
      // no scrollback there to move a cursor over.
      if (outcome.kind === "refused") s.pushNotice(outcome.reason);
      return "done";
    }

    // Both act on one pane's buffer, and both are handled with no pane for the reason
    // ⌘W is — with nothing focused there is nothing the keystroke could have reached.
    // What they must not do is change nothing quietly: each of these is a palette row,
    // and a row is pressed deliberately in a way a stray chord is not.
    case "terminal.clear":
      if (pane) clearPane(pane);
      else s.pushNotice(t("app.notice.noPaneToClear"));
      return "done";
    case "terminal.copyJoined":
      copyJoined(pane);
      return "done";
    case "terminal.showCovered":
      showCovered(pane);
      return "done";
    case "terminal.mouse":
      togglePaneMouse(pane);
      return "done";
    case "terminal.selectAll":
      if (pane) selectAllInPane(pane);
      else s.pushNotice(t("app.notice.noPaneToSelect"));
      return "done";
    // Movement between recorded command starts, not a scroll of a fixed distance.
    // These used to move ten lines, which is navigation only for as long as no command
    // prints more than ten lines — and a pane with no shell integration has no command
    // starts at all, so it says so once rather than scrolling and calling it a jump.
    //
    // Handled either way: the outcome decides what is said, never whether the keystroke
    // is consumed, and letting ⌘↑ through to the shell as well would send it a cursor
    // key the user did not press.
    case "block.prev":
    case "block.next": {
      if (!pane) {
        // The third reason there is nothing to move between, said beside the two the
        // pane itself raises below. Left silent, this was the one case where the answer
        // came from having no pane at all and the surface said nothing about it.
        s.pushNotice(t("app.notice.noPaneForBlocks"));
        return "done";
      }
      const outcome = goToBlock(pane, action === "block.next");
      if (outcome.kind === "no-integration") {
        // The pane's own sentence, which is also the one it raised when the shell
        // started — so `pushNotice` recognises it and the answer stays at one entry.
        s.pushNotice(outcome.reason);
      } else if (outcome.kind === "no-marks") {
        s.pushNotice(t("app.notice.noBlockBoundaries"));
      }
      // `at-end` says nothing: the first or last command is already on screen.
      return "done";
    }

    case "bookmark.prev":
    case "bookmark.next":
      if (!pane) s.pushNotice(t("app.notice.noPaneForBlocks"));
      else if (!goToBookmark(pane, action === "bookmark.next"))
        s.pushNotice(t(action === "bookmark.next" ? "app.notice.noLaterBookmark" : "app.notice.noEarlierBookmark"));
      return "done";

    case "terminal.zoomIn":
      s.setAppearance({ fontSize: Math.min(s.appearance.fontSize + 1, 32) });
      return "done";
    case "terminal.zoomOut":
      s.setAppearance({ fontSize: Math.max(s.appearance.fontSize - 1, 9) });
      return "done";
    case "terminal.zoomReset":
      // The size it started from, which is Ghostty's where the config gives one (#968).
      if (s.ghostty.read?.values.fontSize) s.takeFromGhostty("fontSize");
      else s.setAppearance({ fontSize: 13 });
      return "done";

    default:
      // Unhandled: the keystroke belongs to whatever is running.
      return "unhandled";
  }
}

// ------------------------------------------------------------------ helpers

/**
 * Open a different project, and rebuild everything that depends on which one.
 *
 * The root is inferred at launch, and an inference can be wrong: `tauri dev` runs
 * the binary from the Tauri crate's own directory, so Tervin would root itself at
 * one crate and index sixty-odd files out of a repository of several hundred. With
 * no way to change it from inside the app, the only fix was to relaunch from
 * somewhere else — which a packaged build does not let you do at all.
 *
 * The environment is refreshed rather than assumed, so the path shown is the one
 * the backend accepted after expanding and validating it.
 *
 * Exported because the palette is now the only thing that calls it: the top bar's
 * project button became the identity button, which opens the palette. The shape of
 * the dependency is the same one `TwoColumn` already has — a component reaching the
 * shell for something the shell owns — and the alternative, a copy of this in the
 * palette, is two ways to change the project that can drift on which caches they
 * rebuild afterwards.
 */
export async function chooseProject(s: ReturnType<typeof useWorkspace.getState>) {
  try {
    const picked = await open({
      directory: true,
      multiple: false,
      title: t("app.openAProject"),
      defaultPath: s.environment?.project_root ?? undefined,
    });
    if (typeof picked !== "string") return;
    // Said before the host is asked, not after it answers. `set_project_root` moves
    // `state.project_root` inside the call, so from here until `refreshEnvironment`
    // returns, the host is on the new project and this window still names the old one.
    // A surface comparing the root against its own snapshot sees two values that agree
    // and cannot tell it is in that gap.
    s.beginProjectSwitch();
    const accepted = await api.setProjectRoot(picked);
    // The environment first, because opening a project is one of the moments the host
    // can hand back a notice that was not there before. Then `adoptProject`, which every
    // route into a new root shares — see its own comment for why the caches it rebuilds
    // are named there rather than at each caller.
    await s.refreshEnvironment();
    await s.adoptProject(accepted);
  } catch (e) {
    s.pushNotice(describeError(e));
  }
}

/**
 * What a person calls this project: the last segment of its root.
 *
 * "no project" when there is no root, which is the one case a name cannot be taken from.
 * Deliberately not `shortenPath`: that answers "where is this" and the identity button
 * asks "which project is this", and the middle of a path answers neither inside 170
 * pixels.
 */
export function projectName(root: string | null | undefined): string {
  if (!root) return t("app.noProject");
  const parts = root.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? root;
}


