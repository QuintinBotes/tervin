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

import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import * as api from "./lib/api";
import { open } from "@tauri-apps/plugin-dialog";
import {
  activeChromeId,
  approvalSheetOpen,
  defaultPaneFields,
  describeError,
  describeHost,
  inspectorVisible,
  keyContextFor,
  profileAppearance,
  runningInPanes,
  tabDisplayTitle,
  tabFullTitle,
  threadsNeedingUser,
  nextPaneWantingYou,
  useKeymap,
  useWorkspace,
  type Appearance,
  type ClipboardRequest,
  type FinishedBlock,
  type Pane,
  type Surface,
  type PendingClose,
  type ThreadView,
} from "./lib/store";
import { applyChrome, findChrome } from "./design/themes";
import { containTab } from "./lib/focustrap";
import { beginReorderDrag } from "./lib/reorder";
import { programStatusLabel, t } from "./lib/strings";
import { lineFromEvent } from "./lib/logfeed";
import { listPanes, serialise as serialisePaneTree } from "./lib/panes";
import {
  ACTION_STATUS,
  formatChord,
  keymapFor,
  matchesChord,
  parseChord,
  parseSendText,
  type KeyBinding,
  type KeyContext,
  type Keymap,
} from "./lib/keymap";
import {
  clearPane,
  currentLine,
  goToBlock,
  paneIdForBackendPane,
  paneObservability,
  scrollbackKey,
  selectAllInPane,
  serialisePane,
  stepPaneAccess,
  submitToPane,
  toggleScrollback,
  useAltScreen,
} from "./components/TerminalPane";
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
// The v3 shell. `ui/src/shell/` is the furniture the design draws around a surface, as
// against `ui/src/components/`, which is the surfaces themselves. `Shell` is the frame the
// window is: the bar, the rail, the surface area and the toast host, in one grid.
import { Shell } from "./shell/Shell";
import { ApprovalSheet } from "./components/ApprovalSheet";
import { ContextInspector } from "./components/ContextInspector";
import { CommandPalette } from "./components/CommandPalette";
import { UniversalSearch } from "./components/UniversalSearch";
import { KeyReference } from "./components/KeyReference";
// The tab strip's finished marker and a Block's own row have to agree about what
// "failed" looks like, so they read the status through the same function — and the
// same for a program's OSC 9;4 progress, whose wording the strip must not re-derive.
import { progressLabel, progressTitle, toneForStatus } from "./components/BlocksPanel";
// Static: it draws the one surface nobody has written, and a chunk of its own would be
// a fetch to say a place does not exist yet. It was what a launch opened on until phase 3
// built the Board, which is the import below.
import { UnbuiltSurface } from "./components/UnbuiltSurface";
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
import { WorkspaceDirectory } from "./components/WorkspaceDirectory";
import { Notebook } from "./components/Notebook";
import { Workflows } from "./components/Workflows";
import { MarkdownView } from "./components/MarkdownView";
import { CommandHistory } from "./components/CommandHistory";
import { PasteHistory } from "./components/PasteHistory";
import { DirectoryJump } from "./components/DirectoryJump";
import { CompletionMenu } from "./components/CompletionMenu";
import { GitPanel } from "./components/GitPanel";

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
const SpecsSurface = lazy(() =>
  import("./surfaces/specs/SpecsSurface").then((m) => ({ default: m.SpecsSurface })),
);
const ReviewSurface = lazy(() =>
  import("./surfaces/review/ReviewSurface").then((m) => ({ default: m.ReviewSurface })),
);
const LedgerSurface = lazy(() =>
  import("./surfaces/ledger/LedgerSurface").then((m) => ({ default: m.LedgerSurface })),
);
const RunsSurface = lazy(() =>
  import("./surfaces/runs/RunsSurface").then((m) => ({ default: m.RunsSurface })),
);
const HistorySurface = lazy(() =>
  import("./surfaces/history/HistorySurface").then((m) => ({ default: m.HistorySurface })),
);
const DebugSurface = lazy(() =>
  import("./surfaces/debug/DebugSurface").then((m) => ({ default: m.DebugSurface })),
);
const SettingsSurface = lazy(() =>
  import("./surfaces/settings/SettingsSurface").then((m) => ({ default: m.SettingsSurface })),
);
const AgentsView = lazy(() =>
  import("./surfaces/agents/AgentsSurface").then((m) => ({ default: m.AgentsSurface })),
);
const OverviewSurface = lazy(() =>
  import("./surfaces/overview/OverviewSurface").then((m) => ({ default: m.OverviewSurface })),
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
  show: (previous, next) => useWorkspace.getState().replaceNotice(previous, next),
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
 * The surfaces, in the order the switcher shows them, and which six are `primary`.
 *
 * Exported because the palette lists them too, and it used to list them from a literal
 * of its own: that copy had four members to this one's five, so History — bound to ⌘5,
 * in `ACTION_STATUS`, and in the nav below — was the one surface a search could not
 * find. Two lists cannot disagree if there is one. That is why adding a surface here is
 * the whole of adding it to the palette, the keymap's table and the switcher as well.
 *
 * **`primary` is where on the rail a member is drawn, not a second list.** The rail draws
 * the six a working session moves between and folds the other six under one More
 * disclosure, so the flag says which side of that control a member sits on. The top bar's
 * tab row read a `tab` flag here until the row was removed: it repeated five of these a
 * few hundred pixels from the rail, and two navigations is one more than a window needs.
 * Folded is not removed. The palette, the chords and the rail's own More reach all
 * twelve, and `marks_the_surface_you_are_on_exactly_once_whether_more_is_open_or_closed`
 * in `shell/shell.dom.test.tsx` walks every surface through the rail both ways.
 *
 * **One of these is not built in this tree yet**, Insights, and it draws an `Empty`
 * naming the specification. Specs is not among them: it draws the plan review it took
 * over from `PlanSurface` in phase 3, and Board left the list when phase 3 built it; Runs
 * followed in Task 14, and Overview when it was drawn from reads the window already had.
 * Insights is in the switcher rather than absent from it, because a surface reachable by a
 * chord and named nowhere is precisely the defect this one-list rule exists to prevent.
 */
export const SURFACES: { id: Surface; label: string; primary: boolean }[] = [
  // First in the list and folded: Overview is the morning read, and the primary six are
  // what a working session moves between.
  { id: "overview", label: "Overview", primary: false },
  // What a launch opens on, which is `store.ts`'s default.
  { id: "terminal", label: "Terminal", primary: true },
  { id: "board", label: "Board", primary: true },
  // The question this surface answers, *what is waiting on you*, is the one with a
  // deadline attached: an ACP agent waits indefinitely, and a Claude Code hook waits about
  // a minute, or a few seconds on an older release, before the call is denied.
  { id: "agents", label: "Agents", primary: true },
  // Specs, drawn by `surfaces/specs/SpecsSurface.tsx`, which is `PlanSurface` after
  // phase 3 moved it. The label is the surface the switcher names, because a row reading
  // "Plan" would name a component rather than a place.
  { id: "specs", label: "Specs", primary: true },
  { id: "runs", label: "Runs", primary: false },
  { id: "insights", label: "Insights", primary: false },
  { id: "review", label: "Review", primary: true },
  // The Ledger is what somebody opens to find out what actually happened.
  { id: "ledger", label: "Ledger", primary: false },
  // History holds prompt history and its search, which the Ledger does not: the Ledger
  // is what ran, and this is what was asked. It is the one you go to deliberately, which
  // is why it is folded and on a shifted chord.
  { id: "history", label: "History", primary: false },
  { id: "debug", label: "Debug", primary: false },
  // Last, and a surface rather than the dialog it was until phase 2b: it is a place with
  // a sub-nav and twelve sections, and a dialog over the workspace was a place pretending
  // to be an interruption. Primary because ⌘5 and ⌘, both land here.
  { id: "settings", label: "Settings", primary: true },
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
 * Everything between the window edge and the well that is there whatever the user has
 * configured, in pixels.
 *
 * `--inspector-w` at 330, `--surface-pad` twice for zone 2's padding and once more for
 * its gap (372 in all), then the pane's own `--sp-3` on each side, the two 1px well
 * borders and xterm's 14px scrollbar gutter (32).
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
const INSPECTOR_FIXED_CHROME = 404;

/**
 * A vertical tab strip's width plus nothing else — it draws no border and no fill.
 *
 * The literal is `TabStrip`'s own, and the two have to move together: a strip that got
 * wider without this would take the extra out of the well.
 */
const TAB_STRIP_W = 168;

/**
 * The surface rail's two widths, which stand between the window edge and every surface.
 *
 * A copy of `glow.css`'s `.glow-rail`, and the copy is what `design/columns.test.ts`
 * exists to hold: the rail is a stylesheet rule and this is arithmetic, and there is no
 * way for TypeScript to read a CSS declaration. It is counted for the same reason the file
 * explorer and a vertical tab strip are counted below: all three take width from the well
 * before the inspector is asked whether it fits, and it is the one of the three that is
 * always there.
 */
const RAIL_W = { collapsed: 64, expanded: 220 } as const;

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
 *  - **A vertical tab strip**, 168px on the left or the right, likewise.
 *  - **The surface rail**, which is new in the v3 shell and is the only one of the four
 *    that is always drawn: 64 with its icons, 220 with its labels. It is a preference
 *    rather than a layout, so a reader who expands the rail takes 156px out of the well
 *    and the inspector has to close 156px sooner.
 *
 * The two columns are the Terminal surface's, and they are counted whatever surface is
 * showing on purpose: a threshold that changed as the user walked between surfaces would
 * open and close the column under them, and over-closing is the direction this threshold
 * has always erred in.
 */
function inspectorMinWidth(
  appearance: Appearance,
  listColumnWidth: number,
  railExpanded: boolean,
): number {
  const well = WELL_MIN_COLUMNS * appearance.fontSize * CELL_W_PER_FONT_PX;
  const tabs =
    appearance.tabBarPosition === "left" || appearance.tabBarPosition === "right"
      ? TAB_STRIP_W
      : 0;
  // The same clamp `ExplorerColumn` applies to the stored width, plus the 1px rule it
  // draws and the 5px `ColumnHandle` beside it.
  const explorer = appearance.explorerVisible
    ? Math.max(180, Math.min(listColumnWidth, 520)) + 6
    : 0;
  const rail = railExpanded ? RAIL_W.expanded : RAIL_W.collapsed;
  return Math.ceil(INSPECTOR_FIXED_CHROME + well + tabs + explorer + rail);
}

/*
 * `NARROW = 860` was here, and it is deleted rather than left as a number nothing can
 * reach.
 *
 * It was the width below which a two-column surface hid its supporting column entirely and
 * offered a button to bring it back: collapse, never squeeze, because a two-column
 * compromise at 700px gives two unusable columns instead of one good one. That argument was
 * right and the threshold is now unreachable, `tauri.conf.json` refuses a window narrower
 * than 1280, so `window.innerWidth < 860` is false for the life of every process, and a
 * branch nothing can enter is worse than no branch: it is a rendering nobody sees, nobody
 * maintains, and every reader has to reason about.
 *
 * The design's own breakpoints are 1280, 1440 and 1920, and none of the three collapses a
 * column: what changes across them is the Board's column width and, above 1920, a cap on
 * the content. The one threshold that survives in this file is `inspectorMinWidth`, which
 * is not a breakpoint at all but arithmetic against the well's eighty columns.
 */

export default function App() {
  const s = useWorkspace();
  const bootstrapped = useRef(false);

  // Theme as CSS variables: one style recalculation, no reflow, no flash.
  //
  // The *effective* chrome, which is not always the one in the picker: with sync on it
  // is Paper or Graphite according to the observed system.
  //
  // The custom-palette registry is deliberately *not* an input here any more. Before
  // spec 20.4 it was, because a saved edit could change the colours the workspace itself
  // was drawn in without changing any id; a palette cannot do that. Everything this
  // effect writes comes from one of two module constants, so the only things that can
  // move it are the record and the observed system.
  useEffect(() => {
    applyChrome(findChrome(activeChromeId(s.appearance, s.systemAppearance)));
    const root = document.documentElement;
    root.style.setProperty("--font-mono", s.appearance.fontFamily);
    root.style.setProperty("--font-mono-size", `${s.appearance.fontSize}px`);
    root.style.setProperty("--font-mono-line-height", String(s.appearance.lineHeight));
    root.style.setProperty(
      "--mono-ligatures",
      s.appearance.ligatures ? "common-ligatures" : "none",
    );
  }, [s.appearance, s.systemAppearance]);

  // Recomputed on render because the terminal font size, the explorer and the tab strip
  // all move it, and all three are controls the user reaches without touching the window.
  const inspectorMin = inspectorMinWidth(s.appearance, s.listColumnWidth, s.railExpanded);

  useEffect(() => {
    const onResize = () => {
      // The layout's answer to the inspector question, kept apart from the user's:
      // `inspectorOpen` is not touched here, so a window dragged narrow and back wide
      // again reopens exactly what was asked for. `getState` rather than `s`, so the
      // listener does not close over a store snapshot it would then hold stale.
      useWorkspace.getState().setInspectorForceClosed(window.innerWidth < inspectorMin);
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
  }, [inspectorMin]);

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
      void s.loadRecentThreads();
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
      const restored = await s.restoreSession((saved) => ({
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
      }));
      if (!restored) s.ensureFirstPane(makePane());

      // The window now holds what it is going to hold, so it may start saving. Before
      // this line the store's `tabs` describe a window that has not opened yet, and the
      // debounced save below is perfectly capable of firing on them — it did, and it
      // wrote an empty session over the one this restore was about to read. See
      // `saveSession`.
      s.markBootstrapped();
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
          state: "starting",
          events: [],
          capabilities: thread.capabilities,
          permissions: thread.permissions,
          info: null,
          paneId: null,
          storedOnly: false,
          interruptedByRestart: undefined,
          placement: thread.placement,
        });
        for (const notice of thread.attachment_notices) store().pushNotice(notice);
        void store().refreshThreadInfo(thread.thread_id);
      }),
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
        if (p.result) void store().noteApprovalAnswered(p.requestId, p.result, p.command);
      }),
      api.on<{ threadId: string; state: api.ThreadState }>("thread://state", (p) =>
        store().setThreadState(p.threadId, p.state),
      ),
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
        void (async () => {
          const s = store();
          try {
            if (link.kind === "project") {
              // First, and the gap here is wider than the picker's: the payload is a
              // report of a move the host has already made, so the window has been
              // behind since before this event was delivered.
              s.beginProjectSwitch();
              await s.refreshEnvironment();
              // The host's own path, already opened and already contained — the payload
              // is a report of what it did, not a request to do it.
              await s.adoptProject(link.path);
              return;
            }
            // Loaded from the event store rather than looked up in memory: a link can
            // name a Thread that ended weeks ago, which is exactly the reason to have a
            // link to one. The same route the prompt history's Open Thread takes.
            await s.openStoredThread(link.threadId);
            s.setSurface("agents");
          } catch (e) {
            // The one thing a link may put on the rail, and only because this half is
            // Tervin's own failure rather than the link's: the host already validated the
            // id, so a refusal here is a read that did not work. A refusal of the *link*
            // is logged and never shown — a sentence chosen by whatever sent it would be
            // a web page writing into the workspace.
            s.pushNotice(describeError(e));
          }
        })();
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
        s.addTab();
        s.addPane(makePane(p.cwd ?? undefined));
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
      // An agent someone started in a pane. Arrives before that Thread's events, which
      // the store holds rather than draws until it has been told the Thread exists.
      //
      // Translated here because this is the one place that knows both ids. `pane_id` on
      // the wire is the session `pty_spawn` named; the store's panes are keyed by the
      // ids `makePane` generated in this window, and until this line the two were used
      // interchangeably — which is why "Show the pane" was never drawn for any real
      // observed session. Null when no open pane holds that session, and the store keeps
      // it null rather than guessing: see `ThreadView.windowPaneId`.
      api.on<api.ObservedThread>("thread://observed", (thread) =>
        store().observeThread(
          thread,
          thread.pane_id ? paneIdForBackendPane(thread.pane_id) : null,
        ),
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
      }),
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
      // Spec 050: Mark Program Notifications Read in the menu bar extra.
      api.on<void>(api.ATTENTION_CLEARED_EVENT, () => store().clearPaneBells()),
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
      // `pane://cwd` is deliberately not here. It names a pane by the id the *backend*
      // generated in `pty_spawn`, which is not the id the store keys panes by, so a
      // lookup from here finds nothing and quietly does nothing — the pane's directory
      // never moved. `TerminalPane` holds both ids and subscribes there instead.
      // `clipboard://requested` and `clipboard://read-refused` are deliberately not here
      // either, and for the same reason as `pane://cwd`: both name a pane by the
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
      // `titlePinned` is watched as well as `title`: dropping a pin leaves the title
      // string untouched, so without it the one change that matters would not be saved.
      st.tabs.map((t) => [
        t.id,
        t.title,
        t.titlePinned,
        t.root && serialisePaneTree(t.root),
        t.activePaneId,
      ]),
      Object.values(st.panes).map((p) => [p.id, p.cwd, p.program]),
    ]),
  );
  const restoreEnabled = useWorkspace((st) => st.appearance.restoreSession);

  useEffect(() => {
    const handle = setTimeout(() => {
      void useWorkspace.getState().saveSession(serialisePane);
    }, 1200);
    return () => clearTimeout(handle);
  }, [layoutKey, restoreEnabled]);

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
    () => keymapFor(s.keybindings, s.customKeybindings),
    [s.keybindings, s.customKeybindings],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const store = useWorkspace.getState();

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
      if (pane && scrollbackKey(pane, e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // The same function the hint bar asks about `document.activeElement`, so a bar
      // that says ⌘K clears the terminal is looking at the context this key will
      // actually resolve in.
      const context = keyContextFor(e.target as Element | null, store);

      // The second half of a two-chord sequence, when a first half is pending. The
      // prefix keystroke was consumed on the possibility of a sequence; this key
      // settles it one way or the other, and the rail slot holding the prefix goes
      // away with the answer.
      const pending = store.pendingKeyPrefix;
      if (pending !== null) {
        // A modifier alone is the prefix still being held down, not the second chord:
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
        const held = parseChord(pending);
        if (e.repeat && held && matchesChord(e, held)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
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
        if (completed && dispatchBinding(completed, pane)) {
          e.preventDefault();
          e.stopPropagation();
        }
        // A key that completes no sequence falls through to the program — the
        // load-bearing invariant, kept on the second key as much as the first — and
        // is deliberately not re-offered to `resolveBinding`: a broken sequence
        // aborting into some other action would fire a binding nobody meant to press.
        return;
      }

      // Copy and paste are among the chords this answers `null` for: they are the
      // platform's, and `keymap.ts` says why. There were two special cases here for
      // them, which resolved a binding and then declined to act on it — a longer way of
      // arriving where an unbound chord already arrives.
      const hit = keymap.resolveBinding(e, context);
      if (hit) {
        // Only a handled action consumes the key. Anything else falls through to
        // the program in the pane, which is what keeps vim and emacs usable.
        if (dispatchBinding(hit, pane)) {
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

  return (
    <>
      <Shell keymap={keymap} waitingCount={waiting.length}>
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
          {/* Specs draws the plan review until phase 3 folds it into the Specs surface's
              proposed tasks. The component keeps its name and its empty state's route;
              what moved is the place, because deleting it here and writing it again there
              would be the same surface built twice. */}
          {/* The one built surface in this switch that is not lazy. It is inside
              the boundary rather than beside it because it is conditional like the rest:
              what the Terminal's exception is about is a surface that is never unmounted,
              and Board is unmounted the moment somebody leaves it. */}
          {s.surface === "board" && <BoardSurface />}
          {s.surface === "specs" && <SpecsSurface />}
          {s.surface === "agents" && <AgentsSurface />}
          {s.surface === "review" && <ReviewWithRepository />}
          {/* `DebugSurface` takes no `narrow`, and it is the only surface here that does
              not: it is the log stacked over the dock at every width, so there is no
              supporting column to collapse and a prop that decided nothing would read as
              a two-column surface that had forgotten to become one. */}
          {s.surface === "debug" && <DebugSurface />}
          {s.surface === "ledger" && <LedgerSurface />}
          {s.surface === "runs" && <RunsSurface />}
          {s.surface === "history" && <HistorySurface />}
          {/* Settings, drawn as a surface rather than as a dialog over one. The body is
              the same panel it was; what it lost is the scrim, the fixed 940 by 660 box
              and the close button, none of which a place has. */}
          {s.surface === "settings" && <SettingsSurface />}
          {s.surface === "overview" && <OverviewSurface />}
          {/* The one the v3 build has not written yet, Insights. It says so and names the
              specification section that describes it, because a rail item that switched to
              a blank rectangle is a silent disabled control and one that was simply missing
              is the defect the one-list rule exists to prevent. It draws nothing on the
              eleven surfaces above, which is why there is no condition here: the list of
              which one is the component's, and a copy of it in this switch would be the
              second list. */}
          <UnbuiltSurface surface={s.surface} />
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
      {s.workspaceDirOpen && <WorkspaceDirectory />}
      {s.workflowsOpen && <Workflows />}
      {s.notebooksOpen && <Notebook />}
      {s.markdownFile !== null && <MarkdownView />}
      {s.commandHistoryOpen && <CommandHistory />}
      {s.pasteHistoryOpen && <PasteHistory />}
      {s.directoryJumpOpen && <DirectoryJump />}
      {s.completionMenu && <CompletionMenu subject={s.completionMenu} />}
      {s.referenceOpen && <KeyReference />}
      {/* Derived, so that a request the user moved into the inspector cannot end up
          with two renderings on screen or none at all. */}
      {approvalSheetOpen(s) && <ApprovalSheet />}
      {s.pendingClose && <CloseDialog pending={s.pendingClose} />}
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
  const s = useWorkspace();
  const dismiss = () => s.setPendingClose(null);

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={t("app.tabClose.label")}
      onClick={dismiss}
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
          <span className="dot dot-amber" aria-hidden="true" />
          <strong className="title">Close “{pending.title}”?</strong>
        </div>

        <div style={{ padding: "var(--sp-7)", overflow: "auto" }}>
          {pending.running.length > 0 && (
            <>
              <p className="meta" style={{ margin: 0, textWrap: "pretty" }}>
                {t("app.tabClose.running", { n: pending.running.length })}
              </p>
              <pre
                className="mono selectable"
                style={{
                  margin: "var(--sp-5) 0 0",
                  padding: "var(--sp-4)",
                  background: "var(--tervin-bg)",
                  border: "1px solid var(--tervin-line)",
                  borderRadius: "var(--radius-button)",
                  maxHeight: 180,
                  overflow: "auto",
                  fontSize: "var(--font-mono-size)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {pending.running.join("\n")}
              </pre>
            </>
          )}

          {pending.unobserved.length > 0 && (
            <>
              <p
                className="meta"
                style={{
                  margin: pending.running.length > 0 ? "var(--sp-5) 0 0" : 0,
                  textWrap: "pretty",
                }}
              >
                {/* The claim, and then the panes' own sentences under it rather than a
                    paraphrase of them here. "A pane here runs a shell Tervin has no hook
                    for" was this dialog guessing at the reason a beat before the reasons
                    themselves were listed — and it guessed one of them, while the list
                    below is written per pane by whatever actually found out. */}
                Whether anything is still running in this tab was not observed.
              </p>
              {pending.unobserved.map((reason) => (
                <p
                  key={reason}
                  className="meta dim"
                  style={{ margin: "var(--sp-3) 0 0", textWrap: "pretty" }}
                >
                  {reason}
                </p>
              ))}
            </>
          )}
        </div>

        <div
          className="row"
          style={{
            padding: "var(--sp-5) var(--sp-7)",
            borderTop: "1px solid var(--tervin-line)",
          }}
        >
          <span className="meta grow">{t("app.tabClose.ends")}</span>
          {/* Focus starts on Cancel, as it does for a path outside the project: the
              dialog is here because closing may cost something, and the answer that
              costs it must not be one Return away. */}
          <button className="btn" onClick={dismiss} autoFocus>
            Cancel
          </button>
          <button
            className="btn btn-danger"
            data-testid="close-confirm"
            onClick={() =>
              pending.scope === "pane" && pending.paneId
                ? s.removePane(pending.paneId)
                : s.closeTab(pending.tabId)
            }
          >
            {pending.scope === "pane" ? "Close pane" : "Close tab"}
          </button>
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
          borderRight: onLeft ? "1px solid var(--tervin-line)" : undefined,
          borderLeft: onLeft ? undefined : "1px solid var(--tervin-line)",
        }}
      >
        <FileExplorer where={where} />
      </div>
      {onLeft && handle}
    </>
  );
}

/**
 * The Review surface with the repository beside it: what the repository looks like, then
 * what changed.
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
  return (
    <TwoColumn
      leftWidth={s.listColumnWidth}
      onResize={s.setListColumnWidth}
      left={
        <div className="col" style={{ minHeight: 0, width: "100%" }}>
          <div className="panel-header">
            <span className="label">Repository</span>
          </div>
          <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
            <GitPanel />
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
      aria-label="Connections"
      tabIndex={-1}
      onClick={() => s.setConnections(false)}
      style={{ display: "grid", placeItems: "center", padding: "var(--sp-6)", zIndex: 150 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface col"
        style={{ width: "min(760px, 96vw)", height: "min(600px, 88vh)" }}
      >
        <div className="grow" style={{ minHeight: 0, overflow: "auto" }}>
          <ConnectionsPanel />
        </div>
        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-2) var(--sp-3)",
            borderTop: "1px solid var(--tervin-line)",
          }}
        >
          <div className="grow" />
          <button className="btn" onClick={() => s.setConnections(false)}>
            Close
          </button>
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
    <div className="row grow" style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}>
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
      className="grow"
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
      <div className="grow" style={{ minWidth: 0, minHeight: 0, display: "flex" }}>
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
 * child would open a `--sp-3` hole in the bar for as long as nothing was waiting.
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
  return `${count} agent${count === 1 ? "" : "s"} waiting on you`;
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
export function finishedElsewhere(finished: Record<string, FinishedBlock>): string {
  const all = Object.values(finished);
  const newest = all[all.length - 1];
  if (!newest) return "";
  const others = all.length - 1;
  return (
    `${newest.command} finished (${newest.status}) in a pane you are not looking at` +
    (others > 0 ? `, and ${others} more` : "")
  );
}

/**
 * The count drawn beside a surface label, and what that count is.
 *
 * Four surfaces carry one, and only while it is above zero. A badge that is always
 * present and sometimes says nothing teaches the eye to stop reading it, which is the
 * same argument the bell's badge is absent under rather than reading zero.
 *
 * `title` is what a pointer asks for and `reads` is what the button is named with, so
 * they are one derivation: a tooltip and an accessible name that disagreed about what
 * a number counts would be two answers to one question.
 *
 * A surface with no count behind it is absent from this table rather than returning
 * zero, and that includes every surface the v3 build has not written yet: a badge over
 * an empty state would be a number about a feature that is not there. `logErrors` is
 * cleared the moment Debug is on screen, so that badge is what arrived while you were
 * not looking rather than a running total of everything that has ever gone wrong.
 */
export function badgeFor(
  surface: Surface,
  counts: {
    awaitingPlan: number;
    waitingAgents: number;
    changed: number;
    logErrors: number;
  },
): { count: number; title: string; reads: string } | null {
  // Specs, because that is where the plan review is drawn from phase 2b on.
  if (surface === "specs" && counts.awaitingPlan > 0) {
    return {
      count: counts.awaitingPlan,
      title: t("app.badge.plan"),
      reads: `${counts.awaitingPlan} waiting for your decision`,
    };
  }
  // Agents waiting on you, not agents running, which is the same argument the Debug badge
  // makes one arm down. A count of what is running is lit for most of a working session,
  // because an agent running is the ordinary state rather than a call for attention, and a
  // badge that is usually lit is one people stop reading. An agent that has stopped to ask
  // is the opposite: it is the one number in the bar with a clock on it, because an ACP
  // agent waits as long as you take and a Claude Code hook about a minute, or a few seconds
  // on an older release.
  //
  // **Rows and not decisions, and the pair the badge names is what settles it.** The badge
  // sits on the rail beside the surface's name, so what it counts has to be what that
  // surface's list holds: the Agents table has one row per agent, and a Thread holding
  // three requests is one row. The other number is on the surface and says so, in the
  // inbox's own heading, which counts questions rather than agents. `waitingAgents` is
  // `threadsNeedingUser`, which is `waitingOnYou` over the whole state, and it is what the
  // surface's title, the top bar's chip and its live region are all drawn from, so the four
  // cannot disagree. `waitingPhrase` writes the sentence for the same reason.
  if (surface === "agents" && counts.waitingAgents > 0) {
    return {
      count: counts.waitingAgents,
      title: "Agents waiting on you",
      reads: waitingPhrase(counts.waitingAgents),
    };
  }
  if (surface === "review" && counts.changed > 0) {
    return {
      count: counts.changed,
      title: "Changed files",
      reads: `${counts.changed} changed file${counts.changed === 1 ? "" : "s"}`,
    };
  }
  // Errors only. A log feed's warning count is a number that is almost never zero — a
  // denied permission is a warning, and so is every event Tervin recorded and could not
  // read — so a badge counting those would be lit for the whole life of the window and
  // would stop meaning anything. An error line is a Thread that failed or a pane whose
  // supervisor went away, which is worth a mark in the bar.
  if (surface === "debug" && counts.logErrors > 0) {
    return {
      count: counts.logErrors,
      title: t("app.badge.debug"),
      reads: `${counts.logErrors} error${counts.logErrors === 1 ? "" : "s"} logged since you last opened Debug`,
    };
  }
  // Background work had a badge here while Tasks was a surface. It went with the
  // surface rather than moving to another one: the Deck draws the running tasks now,
  // and a count in the switcher pointing at a band inside Agents would be a badge about
  // something the label beside it is not.
  return null;
}

/**
 * Whether the focused pane is somewhere the project's git status describes.
 *
 * `gitStatus` is the *project's*: `git_status` confines the directory it is asked about
 * to the project root, which is a boundary spec 13 put there and not one to widen for a
 * label. So the status is about a repository that is still open while the pane may have
 * walked out of it — `cd ~`, and zone 1 went on naming a branch and a changed count over
 * a shell in a directory git has never heard of. Saying nothing is the answer rather than
 * asking git about the pane's own directory: Tervin would have to reach outside the
 * project to find out, and "no branch shown" is a true statement about what the bar knows.
 *
 * **One derivation, because two zones now read it.** It was written inside `TopBar`, and
 * the status rail's branch slot had no equivalent — which is how the same branch name
 * came to be drawn in both bands at once while the rail's own comment claimed it said
 * "what the identity does not". A second copy of this predicate in the rail would be two
 * answers to one question in one window, which is the defect being removed rather than a
 * way of removing it.
 *
 * Typed off the store rather than against a hand-written shape: `WorkspaceState` is not
 * exported, and a structural parameter listing the four fields would be a third place
 * that has to be told when one of them changes.
 */
export function focusedPaneIsInProject(s: ReturnType<typeof useWorkspace.getState>): boolean {
  const paneId = s.tabs.find((x) => x.id === s.activeTabId)?.activePaneId ?? null;
  const paneCwd = paneId ? (s.panes[paneId]?.cwd ?? null) : null;
  const projectRoot = s.environment?.project_root ?? null;
  return (
    !paneCwd || !projectRoot || paneCwd === projectRoot || paneCwd.startsWith(projectRoot + "/")
  );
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
 * above the app — and Paper Chrome allows it on overlays and nowhere else. This is an
 * inset 2px rule in the accent, which is a line drawn with the shadow property rather
 * than an elevation: the same 2px accent edge `.nav-item` and `.list-row` draw with a
 * border, on the one control where a border cannot be used. See the note at the call
 * site for why. `design/geometry.test.ts` allows this one and fails on a second.
 */
function insertionLine(before: boolean, vertical: boolean): string {
  const offset = before ? "2px" : "-2px";
  return vertical
    ? `inset 0 ${offset} 0 0 var(--tervin-accent)`
    : `inset ${offset} 0 0 0 var(--tervin-accent)`;
}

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
export function TabStrip({
  trailing,
  onSelectTab,
}: {
  /** One entry after the tabs, drawn as a tab and owning none of a tab's behaviour. */
  trailing?: { label: string; title: string; selected: boolean; onSelect: () => void };
  /** What selecting a shell tab does, when it is more than making it active. */
  onSelectTab?: (tabId: string) => void;
} = {}) {
  const s = useWorkspace();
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
  const [renaming, setRenaming] = useState<{ tabId: string; value: string } | null>(null);
  // Which tab was right-clicked, and where. Local for the same reason: a menu is a
  // gesture in progress, not something the workspace has a state about.
  const [menu, setMenu] = useState<{ tabId: string; x: number; y: number } | null>(null);
  // Escape has to un-commit a rename that blur is about to commit, and blur fires after
  // the state update that removes the input. A ref, because the blur handler reads it in
  // the same tick and a state write would not be visible yet.
  const abandoned = useRef(false);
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
    document.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`)?.focus();
  }, [renaming]);

  // The menu closes on the next click anywhere and on a resize, which is `ContextMenu`'s
  // arrangement in `TerminalPane` and is here for the same reason: a menu positioned in
  // viewport coordinates is wrong the moment the window it was measured against changes
  // size, and a click outside it is how every menu on this platform is dismissed.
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

  /** Take what was typed, or discard it. */
  function endRename(commit: boolean): void {
    const current = renaming;
    setRenaming(null);
    if (!current || !commit) return;
    s.renameTab(current.tabId, current.value);
  }

  /**
   * Open the rename field on one tab, seeded with what that tab currently reads.
   *
   * One function for both routes rather than two call sites that happen to agree. The
   * double-click has worked since tabs could be renamed at all and nothing said so; the
   * menu is the sentence that says so, and a menu that opened a *different* rename would
   * be a second behaviour to keep in step.
   */
  function beginRename(tabId: string, seed: string): void {
    abandoned.current = false;
    setRenaming({ tabId, value: seed });
  }

  // A strip with nothing in it draws nothing — except where the trailing entry is the
  // something: the Debug surface's log tab is there whether or not a shell is open, and
  // a log that vanished with the last pane would be the record disappearing with the
  // thing it recorded.
  if (s.tabs.length === 0 && !trailing) return null;

  const position = s.appearance.tabBarPosition;
  const vertical = position === "left" || position === "right";

  /**
   * The edge of a tab that faces the well, which is where the selection mark goes.
   *
   * `Tervin.dc.html:206` draws the selected tab's mark as a 2px bar of `--grad` along its
   * bottom, with the well immediately below it. The four strip positions are that one
   * arrangement rotated, so the mark follows the well rather than being pinned to
   * `bottom`: a mark on the far edge would point away from the thing it is claiming.
   *
   * The corner this used to compute is gone. The design draws none anywhere in the strip
   * (`:201`, `:203`), and what was here was `--radius-panel` — 12px, a *panel's* corner on
   * a 29px control, which is the same defect the parent change list names on the palette
   * pill. The comment that stood at the call site said `8px 8px 0 0` while the code wrote
   * 12, which is how long a corner nobody could account for had been there.
   */
  const wellEdge =
    position === "bottom"
      ? "top"
      : position === "left"
        ? "right"
        : position === "right"
          ? "left"
          : "bottom";

  /**
   * The rule between two tabs, on the strip's own axis.
   *
   * A 1px right border per tab, in the design's one border colour, is its separation
   * (`Tervin.dc.html:203`), and
   * it is on every tab rather than on the selected one: the line is what says *these are
   * two tabs*, and a line that appeared with a selection would be a mark as well as an
   * edge. It replaces a 5px gap plus a rule on three sides of the selected tab — with a
   * gap, a ruled tab reads as a box floating in a bar; abutting and ruled, the row reads
   * as the design's, which is one band divided.
   *
   * Written as a longhand rather than a `border` shorthand with three overrides, which is
   * the arrangement this replaces and which serialises to nothing at all through CSSOM as
   * soon as one longhand disagrees with the shorthand holding a `var()`.
   */
  const tabRule = vertical
    ? { borderBottom: "1px solid var(--tervin-line)" }
    : { borderRight: "1px solid var(--tervin-line)" };

  /** What `+` does, which is a preference rather than a decision. */
  function addNew() {
    const store = useWorkspace.getState();
    // To the panes first, and this is not decoration. The strip is drawn on the Debug
    // surface too, and the terminal canvas is `display: none` on every surface but its
    // own — so `+` pressed from Debug starts a real shell on a region the user cannot
    // see, and the control reads as having done nothing. `runAction("pane.new")` and
    // `runAction("tab.new")` both move the surface for exactly this reason, and so does
    // `DebugSurface`'s `onSelectTab`: a tab activated from Debug and left behind would be
    // a selection nobody can see. Creation is the same argument. Idempotent where the
    // panes are already showing, which is every press from the Terminal surface.
    store.setSurface("terminal");
    if (store.appearance.newButtonAction === "pane") {
      store.addPane(makePane());
      return;
    }
    // A tab, and a pane inside it — a tab with no pane is not a usable thing.
    store.addTab();
    store.addPane(makePane());
  }

  return (
    <div
      ref={stripRef}
      className={vertical ? "col" : "row"}
      role="tablist"
      // Named, because `role="tablist"` no longer identifies this strip inside the
      // surface area: the Terminal surface's composer draws the route pair as a Glow
      // `Segmented`, which is a tablist too, and the dock draws a second one. A query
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
      style={
        vertical
          ? {
              // Wide enough for a truncated title. A vertical strip is the only
              // arrangement that stays readable with twenty tabs open.
              width: 168,
              flex: "none",
              minHeight: 0,
              overflow: "auto",
              padding: "var(--sp-2) 0",
              // No gap, because the tabs are ruled now. It was `--sp-0`, 2px, and before
              // that a bare 1 — a hairline's width used as a gap, which is the one value
              // on this axis that reads as a rule somebody forgot to colour. A real rule
              // is what the design uses and what this carries, so the space it stood in
              // for is not wanted beside it.
              gap: 0,
            }
          : {
              height: "var(--tabstrip-h)",
              flex: "none",
              padding: "0 var(--sp-3)",
              // Nothing between two tabs but the rule each one carries, which is the
              // design's strip (`Tervin.dc.html:201` sets no gap and `:203` rules every
              // tab). It was `--dc-1`, five, and the five was there because the tabs had
              // no rules: the selected tab's three ruled sides had its neighbour's
              // transparent border pressed against them, so the shape its fill described
              // had nothing around it to be a shape *against*. A rule is that something.
              gap: 0,
              // The tabs fill the band. That is what makes the selected tab and the well
              // one surface: its fill runs the whole height of the strip and meets the
              // well's top edge, with the 2px mark sitting exactly on the join. They used
              // to be a rung shorter and stood on that edge with a pixel of shoulder above
              // them, which is a second line a pixel away from the one that matters.
              alignItems: "stretch",
            }
      }
    >
      {s.tabs.map((tab) => {
        // The active tab is still the active tab while the trailing entry is showing —
        // the panes are where they were — but only one entry in a tablist may be
        // selected, and the selected one is what is on screen.
        const selected = tab.id === s.activeTabId && !trailing?.selected;
        const panes = tab.root ? listPanes(tab.root) : [];
        const anyExited = panes.some((id) => s.panes[id]?.exited);
        const anyBell = panes.some((id) => s.panes[id]?.bell);
        // One of the other two sources in `paneWantsYou`. The chord goes to a pane holding a waiting
        // Thread, so a tab holding one says so; reading the bell alone left a tab the
        // chord would open with nothing drawn on it.
        const anyThreadWaiting = threadsNeedingUser(s).some(
          (thread) => thread.windowPaneId != null && panes.includes(thread.windowPaneId),
        );
        // The third source in `paneWantsYou`: a program saying it is blocked on input
        // (OSC 7501). Computed here and not read from that function because the marker
        // has to say which kind of waiting it is, and this one is the program's claim.
        const anyProgramBlocked = panes.some(
          (id) => s.panes[id]?.programStatus?.state === "blocked",
        );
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
              ? `${running.length} commands still running, oldest: ${running[0]!.command}`
              : running.length === 1
                ? `Still running: ${running[0]!.command}`
                : finished
                  ? `Finished (${finished.status}): ${finished.command}`
                  : anyExited
                    ? "A pane in this tab has exited"
                    : undefined;
        // The program's sentence stands alone or after the bell's and the Thread's, never
        // in place of them and never worded as theirs.
        const activity = !anyProgramBlocked
          ? activityBesidesProgram
          : anyBell || anyThreadWaiting
            ? `${activityBesidesProgram}. ${t("app.tabProgramBlocked")}`
            : t("app.tabProgramBlocked");
        /**
         * The same ladder as a shape and a colour, in that order.
         *
         * **A glyph rather than the 5px dot this replaces.** The dot said five things in
         * five colours and no shape, which is `CLAUDE.md`'s instant reject — colour as
         * the only statement of a state — and the sentence above it lived in `title` and
         * `aria-label`, where nobody looking at the screen could read it. The design's own
         * tab marker is a bracketed mono glyph (`Tervin.dc.html:204`) and the brackets are
         * why it survives at 10.5px: they give the mark an outline to be read against.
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
        const shown = tabDisplayTitle(tab, s.panes);
        // What the program actually wrote, before the path was cut to its last segment.
        // The strip shows the segment because sixty characters of `user@host:~/…` is the
        // same sixty characters on every tab; the whole of it is still one hover away,
        // and equal to `shown` whenever nothing was cut.
        const full = tabFullTitle(tab, s.panes);

        // The field replaces the tab rather than sitting inside it. A `<button>` may
        // not contain interactive content — the same rule the ✕ below is a `<span>`
        // for — and a text field inside a control that answers Space by activating is
        // the case where what the browser builds from it stops being a detail.
        if (renaming?.tabId === tab.id) {
          return (
            <div
              key={tab.id}
              className="row"
              style={{
                // The same box the tab occupies, so committing or cancelling does not
                // shuffle every tab after it sideways — height and inset both, which is
                // why they moved together when the tab's did.
                height: "var(--tabstrip-h)",
                padding: vertical ? "0 var(--sp-3)" : "0 var(--sp-5)",
                flex: "none",
                minWidth: 0,
                // No fill behind the field. It had one while the selected tab had one
                // too; with the row's chrome gone the field's own accent border is the
                // only mark it needs, and a lone filled box in a flat row reads as a
                // tab that has been selected differently from every other tab.
              }}
            >
              <input
                className="mono"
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
                aria-label="Tab name"
                // The only place the two rules can be stated: a tab strip has no room
                // for a hint, and a rename that pinned with no way back would be a
                // control that cannot be undone.
                title={t("app.tabRename.help")}
                onChange={(e) => setRenaming({ tabId: tab.id, value: e.target.value })}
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
                  // fill and the ink are the element rule's in `base.css` and were
                  // repeated here; the corner was a `2` on no scale this product has,
                  // and dropping it lets the field take `--radius-button` like every
                  // other input.
                  border: "1px solid var(--tervin-accent)",
                  // The face comes from `.mono`, which carries the ligature setting
                  // too. Only the size is set here: a form control inherits neither
                  // from the strip around it.
                  fontSize: "var(--text-meta)",
                  // The inline rung, in a 36px strip. It was `calc(--tabstrip-h - 8px)`
                  // — 21, a height derived from the strip rather than chosen, and one
                  // pixel off the rung the rest of the product's small controls sit on.
                  padding: "0 var(--sp-1)",
                  height: "var(--h-28)",
                }}
              />
            </div>
          );
        }

        return (
          <button
            key={tab.id}
            role="tab"
            // How the keyboard is put back on this tab after its rename field closes. The
            // field replaces the whole button rather than sitting inside it, so the node
            // React draws afterwards is a new one and remembering the old element would
            // not have worked; the tab has no id in the DOM to find it by, so it gets one.
            data-tab={tab.id}
            aria-selected={selected}
            onClick={() => {
              // A drag that ended over another tab still produces a click, and acting on
              // it would move the user to whichever tab they dropped onto rather than
              // leaving them where the reorder put things.
              if (dragged.current) return;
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
              });
            }}
            // The single click underneath still runs, and should: double-clicking a
            // background tab moves to it and then renames it, which is the order the
            // two things want to happen in anyway.
            //
            // Seeded with what the tab currently reads, so renaming a tab that is
            // wearing its pane's title starts from that title rather than from blank.
            onDoubleClick={() => beginRename(tab.id, shown)}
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
            className="row"
            style={{
              // The strip's own height, in both arrangements: the tab *is* the band, which
              // is what lets its fill meet the well with nothing in between.
              height: "var(--tabstrip-h)",
              // 12px, which is the design's inset for a tab (`Tervin.dc.html:203`). It was
              // 13, and 11 before that — `.btn`'s own, chosen so a tab lined up with the
              // buttons in the bar above it, which has since moved to the footer.
              padding: vertical ? "0 var(--sp-3)" : "0 var(--sp-5)",
              gap: "var(--sp-2)",
              flex: "none",
              // The selection mark is absolutely positioned against this box.
              position: "relative",
              // Selection is weight, colour, the well's own fill and a 2px gradient on the
              // edge that faces the well — the design's four (`Tervin.dc.html:593-595`).
              //
              // It was weight and colour alone, and the argument for that was a good one:
              // nothing reserves space for a mark that is not there. What the fill adds is
              // not decoration on top of it — `--tervin-well` is the colour of the
              // rectangle directly below the strip, so the tab says *this is the well you
              // are looking at*, which weight cannot say. With three tabs open and the
              // panes behind another surface, weight alone left the strip and the canvas
              // as two unrelated rows.
              background: selected ? "var(--tervin-well)" : "transparent",
              // The rule between two tabs, which every tab carries: see `tabRule`. It
              // replaces a reserved 1px on all four sides plus three coloured ones on the
              // selected tab, an arrangement that existed to keep the tabs from shuffling
              // when a selection moved. Nothing shuffles now because nothing is
              // conditional.
              ...tabRule,
              // Ink out of the well when the tab is wearing the well's fill, and out of
              // the chrome when it is not. Under Paper those are different colours and
              // the chrome's is near-black, which on the well is unreadable.
              color: selected ? "var(--tervin-well-ink)" : "var(--tervin-muted)",
              // No face of its own, so the label inherits the interface sans. It was
              // `--font-mono`, which is the face the user picked for their *shell*: a tab
              // is chrome and the design sets a size and no family here. The marker below
              // keeps a mono face, and says why.
              //
              // **The weight went with the face, and it had to.** Selection was 600 and
              // the argument for it was that a monospaced label draws 600 on the same
              // advance as 400, so the mark cost no layout. In a proportional face it
              // does: the tab gaining the weight and the tab losing it both change width,
              // and every tab after them slides — under a pointer that has not moved,
              // when the switch came from a chord. The design sets no weight either
              // (`Tervin.dc.html:203`, `:593`). What says which tab is selected is the
              // well's fill, the well's ink and the 2px mark below, and the mark is a
              // position rather than a colour.
              //
              // The control rung rather than the metadata one. A tab is the largest text
              // in zone 3 and the thing the eye lands on first; at 11.5 it was set in the
              // size the recording note at the other end of the row is set in, and the
              // caption and the name of the thing were the same weight of voice.
              fontSize: "var(--text-control)",
              justifyContent: "flex-start",
              // Where the drop would land. An inset shadow rather than a border, because
              // a border changes the box the tab is laid out in and every tab after it
              // would shift while the pointer moved — the same reason the bell draws its
              // pulse this way.
              boxShadow:
                dropAt?.tabId === tab.id ? insertionLine(dropAt.before, vertical) : undefined,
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
            <span
              data-tab-activity
              className={`tone-${mark.tone}`}
              style={{
                flex: "none",
                // The chrome's own mono, not the terminal's. `--font-mono` is whatever
                // face the user chose for their shell and the vocabulary here includes
                // ✓ and ✗, neither of which a shell font is required to carry.
                fontFamily: "var(--font-meta)",
                fontSize: "var(--text-chip)",
                // Three advances of the chrome's own mono, held whatever is in them.
                // ✓ and ✗ are absent from both bundled faces — `design/glyphs.test.ts`
                // records which — so they fall to the system face and arrive at a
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
              {mark.glyph}
            </span>
            <span
              className="truncate"
              // Named in full on hover, because the strip truncates and a pinned name is
              // one someone chose. `full` rather than `shown` is the other half of the
              // shortening: the tab reads `tervin` and the hover still says which
              // `~/Projects/tervin` that is, which is the only thing lost by cutting the
              // path — and the only reason cutting it is safe.
              title={tab.titlePinned ? `${shown} · renamed` : full}
            >
              {shown}
            </span>
            {/* A name somebody typed, said on the tab rather than only in its tooltip.
                The difference it marks is real and invisible otherwise: every other tab
                in the strip is wearing whatever its pane last called itself and will
                change under you, and this one will not. `pinned` is the field's own word
                and the redesign's; the sentence is in the tooltip, where there is room
                for it. Deliberately without `.truncate` — it is four characters that
                either fit or are not worth drawing, and the title beside it is the thing
                that gives way. */}
            {tab.titlePinned && (
              <span
                className="dim"
                title={t("app.tabTitle.typed")}
                style={{ flex: "none", fontSize: "var(--text-chip)" }}
              >
                pinned
              </span>
            )}
            {/* Only when split, and marked as a count: a bare number after the title
                reads as part of the name, which made a new pane look like a rename. */}
            {panes.length > 1 && (
              <span className="dim tabular" title={`${panes.length} panes`}>
                ·{panes.length}
              </span>
            )}
            {/* The program's own progress, via OSC 9;4, worded by the same function
                the Block row uses so the two cannot disagree about one program. Text
                only, never a bar: `indeterminate` carries no number, and a bar drawn
                without one would be an invention. */}
            {progress && (
              <span className="dim tabular" title={progressTitle(progress)}>
                {progressLabel(progress)}
              </span>
            )}
            {/* What a program in this tab says about itself, with whose words they are
                written out on the tab and not left to a tooltip. */}
            {programStatus && (
              <span className="dim" data-program-status={programStatus.state}>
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
              aria-label={`Close ${shown}`}
              // The chord is named only on the selected tab, because that is the tab it
              // closes. Offering it beside a background tab's ✕ would read as a second
              // way to do what the pointer is about to do, and it is not one.
              title={selected ? withChord(keymap, "Close tab", "tab.close") : "Close tab"}
              data-tab-close
              onClick={(e) => {
                e.stopPropagation();
                requestCloseTab(tab.id);
              }}
              style={{
                flex: "none",
                marginLeft: "auto",
                paddingLeft: 4,
                // Held open whether or not the ✕ is showing, so a tab does not change
                // width on hover and shuffle every tab after it sideways.
                width: 14,
                // Twenty tabs each wearing a cross is a row of crosses rather than a
                // row of tabs. The selected one keeps it because that is the tab the
                // pointer is heading for anyway.
                visibility: selected || hovered === tab.id ? "visible" : "hidden",
                color: "var(--tervin-muted)",
                // A span's cursor is the text caret and a button's is the arrow. This is
                // a control, so it takes the arrow; base.css carries its hover, which an
                // inline style cannot express.
                cursor: "default",
              }}
            >
              ✕
            </span>
            {/* The design's active mark: 2px of `--grad` along the edge that faces the
                well (`Tervin.dc.html:206`). A gradient on a *selected* element is what
                `DESIGN.md` permits — gradient and glow encode state and focus, and this
                is both — and it is drawn as a child rather than as a border because a
                border changes the box every tab after this one is laid out in, which is
                the same reason the insertion line is a shadow.

                `aria-hidden` because the mark restates `aria-selected`, which the tab
                already carries. */}
            {selected && (
              <span
                data-tab-mark
                aria-hidden="true"
                style={{
                  position: "absolute",
                  // The two axes the bar does not run along, so one declaration covers
                  // all four positions: a horizontal strip's mark spans the tab's width
                  // and a vertical strip's spans its height.
                  ...(wellEdge === "top" || wellEdge === "bottom"
                    ? { left: 0, right: 0, height: 2 }
                    : { top: 0, bottom: 0, width: 2 }),
                  [wellEdge]: 0,
                  background: "var(--tervin-gradient)",
                }}
              />
            )}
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
          className="row"
          style={{
            // The tab's box, whatever the tab's box currently is: this entry's whole
            // claim is that it is in the same row as the tabs, and a rung of its own
            // would say the opposite on the one axis the eye reads a row by. The rule
            // and the mark come with the box for the same reason.
            height: "var(--tabstrip-h)",
            padding: vertical ? "0 var(--sp-3)" : "0 var(--sp-5)",
            gap: "var(--sp-2)",
            flex: "none",
            position: "relative",
            background: "transparent",
            ...tabRule,
            color: trailing.selected ? "var(--tervin-ink)" : "var(--tervin-muted)",
            fontSize: "var(--text-control)",
            justifyContent: "flex-start",
          }}
        >
          {trailing.label}
          {/* The same mark the tabs wear, because this entry's claim is that it is one of
              them. No well fill under it: it is not a pane, so there is no well to be the
              near end of, and the mark and the ink are the whole of its selection. */}
          {trailing.selected && (
            <span
              data-tab-mark
              aria-hidden="true"
              style={{
                position: "absolute",
                ...(wellEdge === "top" || wellEdge === "bottom"
                  ? { left: 0, right: 0, height: 2 }
                  : { top: 0, bottom: 0, width: 2 }),
                [wellEdge]: 0,
                background: "var(--tervin-gradient)",
              }}
            />
          )}
        </button>
      )}

      <button
        className="btn btn-ghost btn-xs"
        onClick={addNew}
        title={
          s.appearance.newButtonAction === "pane"
            ? withChord(keymap, "New pane", "pane.new")
            : withChord(keymap, "New tab", "tab.new")
        }
        aria-label={s.appearance.newButtonAction === "pane" ? "New pane" : "New tab"}
        // A square rather than a short wide button, and the glyph set large enough to be
        // one. `.btn-xs` gave it a label's inset on either side of a single character, so
        // it read as an empty tab at the end of the row; the redesign draws it as what it
        // is, a target for a plus sign. The width is the height, so nothing here is a
        // spacing decision — the inset is zero and the glyph is centred in the box.
        //
        // 36 square, which is `Tervin.dc.html:209` and is the strip's own rung: the design
        // draws this control at exactly the band it sits in. It was `--h-32` in a 29px
        // strip, where a square at the band's height would have overflowed it; at 36 the
        // strip is the rung and the button is the rung, and the two agree by reading it.
        style={{
          flex: "none",
          width: "var(--h-36)",
          height: "var(--h-36)",
          padding: 0,
          justifyContent: "center",
          fontSize: "var(--text-title)",
          // Everything in this row that is not a tab floats in the strip rather than
          // standing on its lower edge. Only a tab has a reason to touch that line — it
          // is where the well begins — and a control sharing it reads as one more tab.
          alignSelf: "center",
        }}
      >
        +
      </button>

      <div className="grow" />

      {!vertical && (
        <button
          // Outlined rather than ghost, and that is a fix as much as a restyle. Nothing
          // in `base.css` draws a pressed `.btn`, so a borderless toggle whose whole
          // state lived in the pressed bit looked identical with the explorer open and
          // with it shut — a state told to the accessibility tree and to nobody looking
          // at the screen, which `design/components.test.ts` had already found and
          // written down. The border makes it read as a control and the fill below is the
          // state, which is what the redesign draws here: `--panel` when the tree is up.
          className="btn btn-xs"
          data-testid="tabstrip-files"
          onClick={() => {
            const store = useWorkspace.getState();
            store.setAppearance({ explorerVisible: !store.appearance.explorerVisible });
          }}
          // The state is in the pressed bit rather than in the label, so the control
          // says one word and a reader is never asked to work out whether "Files" is
          // what it is or what it would do. The chord is named because it is the other
          // way to the same toggle and this row is where zone 3 teaches its keys.
          aria-pressed={s.appearance.explorerVisible}
          title={withChord(
            keymap,
            s.appearance.explorerVisible ? "Hide the file explorer" : "Show the file explorer",
            "explorer.toggle",
          )}
          style={{
            flex: "none",
            // Off the well's edge, for the reason the `+` beside it is: the tabs stand on
            // that line because the selected one *is* the well, and a control standing on
            // it reads as one more tab.
            alignSelf: "center",
            background: s.appearance.explorerVisible ? "var(--tervin-raised)" : "transparent",
            color: s.appearance.explorerVisible ? "var(--tervin-ink)" : "var(--tervin-ink-2)",
          }}
        >
          {/* The chord in the label, not only in the tooltip. This row is where zone 3
              teaches its keys — the same argument `ZoneHint` beside it is drawn on — and
              a tooltip teaches nobody who has not already decided to hover. Dropped
              rather than faked when the action is unbound, so the label never names a
              key that answers nothing. */}
          {[keymap.keysFor("explorer.toggle"), "files"].filter(Boolean).join(" ")}
        </button>
      )}
      {!vertical && <RecordingNote />}

      {menu && (
        <TabMenu
          x={menu.x}
          y={menu.y}
          onRename={() => {
            const target = s.tabs.find((t) => t.id === menu.tabId);
            // Gone between the right-click and the press: the tab it named closed, or a
            // restore replaced the workspace. Nothing to rename and nothing to say.
            if (target) beginRename(menu.tabId, tabDisplayTitle(target, s.panes));
            setMenu(null);
          }}
          onClose={() => {
            requestCloseTab(menu.tabId);
            setMenu(null);
          }}
          onDismiss={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/**
 * The menu a right-click on a tab opens.
 *
 * It exists for one reason: **renaming a tab already worked and nothing said so.** The
 * gesture is a double-click, it has been there since tabs could be renamed at all, and a
 * capability nobody can find is worth what an absent one is. The double-click is
 * unchanged — this is a second door onto the same field, not a replacement for a gesture
 * people who know it are already using.
 *
 * Two rows, and the second is not filler. Closing is what the other pointer gesture on a
 * tab does, so a menu that offered a rename and not a close would be a menu that has to
 * be dismissed before the commoner action is reachable; and both go through the same
 * functions the strip's own controls do — `requestCloseTab`, so a tab with something
 * running still asks, and `beginRename`, so there is exactly one rename in the file.
 *
 * `overlayOpen()` is deliberately not involved. This does not take the keyboard: it is a
 * pointer gesture that ends in a press or a dismissal, unhandled keys go on reaching the
 * terminal throughout, and `ContextMenu` in `TerminalPane` is the same decision made for
 * the same reason one layer down. What *does* take the keyboard is the rename field this
 * opens, which is an `<input>` and holds it by being focused.
 */
function TabMenu({
  x,
  y,
  onRename,
  onClose,
  onDismiss,
}: {
  x: number;
  y: number;
  onRename: () => void;
  onClose: () => void;
  onDismiss: () => void;
}) {
  const items = [
    { label: "Rename tab", run: onRename },
    { label: "Close tab", run: onClose },
  ];

  return (
    <div
      className="overlay-surface"
      role="menu"
      data-testid="tab-menu"
      // The `window` listener that dismisses this is what makes a click anywhere else
      // close it; a click *inside* has already been answered by the row it landed on.
      onClick={(e) => e.stopPropagation()}
      // Escape, because a menu opened by the pointer still has to be leavable by the
      // keyboard. It does not bubble: `overlay.close` answers Escape on `window` in
      // capture and there is no overlay for it to close here.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onDismiss();
      }}
      style={{
        position: "fixed",
        // Nudged inside the viewport so a menu opened on the last tab in a full strip
        // stays reachable. The same arithmetic as `ContextMenu`, against this menu's own
        // width and its two rows.
        left: Math.min(x, window.innerWidth - 180),
        top: Math.min(y, window.innerHeight - items.length * 26 - 16),
        minWidth: 160,
        padding: "var(--sp-1) 0",
        zIndex: 300,
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          onClick={item.run}
          className="row truncate"
          style={{
            width: "100%",
            // The default rung, read rather than written: a menu item is a control and
            // spec 20.9 pins the set it may be one of.
            height: "var(--h-32)",
            padding: "0 var(--sp-6)",
            fontSize: "var(--text-control)",
            color: "var(--tervin-ink)",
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
 * hedged — and gives up the shout: lower case, no tracking, `--tervin-dim`.
 *
 * A weight told by case alone is a state told by styling, which `DESIGN.md` refuses
 * everywhere it is the *only* carrier. It is not the only carrier here: all three
 * sentences are words, and a reader who cannot tell the treatments apart reads exactly
 * the same three claims. What the case adds is which one to look at first.
 */
function RecordingNote() {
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

  const note = altScreen
    ? running
      ? `${running} owns the grid: not recording`
      : "a program owns the grid: not recording"
    : noBlocks
      ? "not forming runs"
      : unplaced
        ? // Both halves, because either alone is the misreading: "recording" without
          // "not drawing" is the claim that was already being made, and "not drawing"
          // without "recording" reads as the row above it.
          "recording runs, not drawing them"
        : "recording every line";

  return (
    <span
      data-testid="recording-note"
      className="truncate"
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
        fontSize: "var(--text-chip)",
        // Case and tracking are the mark, and what they mark is a refusal. All three
        // states wore this, which made the loudest text in zone 3 the one that is true
        // essentially always — `RECORDING EVERY LINE` beside a tab name truncated to make
        // room for it. The resting state keeps its words and gives up the shout.
        textTransform: refusing ? "uppercase" : "none",
        letterSpacing: refusing ? ".08em" : undefined,
        // Muted rather than dim while a refusal is up, and dim while it is not: the two
        // states that say Tervin is *not* recording are the ones worth reading, and the
        // resting one is a caption nobody needs to find.
        color: refusing ? "var(--tervin-muted)" : "var(--tervin-dim)",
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
 * which at `--text-meta` in the interface face is around 90px, plus a two-glyph cap and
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
 * a `.btn-xs`'s 22px height and about 60px wide, and around 130px for the sentence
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
    .filter((binding) => ACTION_STATUS[binding.action ?? binding.id]?.where === "window");

  // At least one, so the narrowest possible window shows a hint and a count rather
  // than a count alone.
  const room = Math.max(1, Math.floor((width - KEY_HINT_RESERVED) / KEY_HINT_WIDTH));
  const shown = listed.slice(0, room);
  const dropped = listed.length - shown.length;
  const referenceChord = keymap.keysFor("keybindings.reference");

  return (
    <div
      className="row"
      data-testid="key-hints"
      style={{
        height: "var(--keyhint-h)",
        flex: "none",
        padding: "0 var(--sp-6)",
        // A rule, and therefore `--line`. This band sits directly on the status rail,
        // so its top edge and the rail's are two hairlines a few pixels apart: they
        // have to be the same colour or the pair reads as a mistake.
        borderTop: "1px solid var(--tervin-line)",
        gap: "var(--sp-6)",
        fontSize: "var(--text-meta)",
        color: "var(--tervin-muted)",
        overflow: "hidden",
        whiteSpace: "nowrap",
      }}
    >
      {shown.map((binding) => (
        <span
          key={binding.id}
          className="row"
          data-testid={`key-hint-${binding.id}`}
          style={{ gap: "var(--sp-1)", flex: "none" }}
        >
          <kbd>{formatChord(binding.keys)}</kbd>
          {binding.label}
        </span>
      ))}

      <div className="grow" />

      {/* Named rather than linked. The reference sheet lists every binding and is one
          chord away, and a button here would be a second route to it sitting beside the
          key it exists to teach. The chord is looked up rather than written out: this
          bar is the one place a stale one would be a printed instruction. With the
          sheet unbound there is no key to name, so the sentence falls back to the other
          place every binding is listed. */}
      {dropped > 0 && (
        <span className="dim" style={{ flex: "none" }}>
          {referenceChord
            ? `${dropped} more · ${referenceChord} for all of them`
            : `${dropped} more in Settings, under Keyboard`}
        </span>
      )}

      <button
        className="btn btn-xs"
        data-testid="key-hints-hide"
        title={t("app.keyHints.hide")}
        onClick={() => useWorkspace.getState().setAppearance({ keyHints: false })}
      >
        Hide
      </button>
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
    ["cache_read_tokens", "cache read"],
    ["cache_write_tokens", "cache write"],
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
 * Whether the rail's branch slot has anything zone 1 is not already saying.
 *
 * Three answers, and each is a fact the identity button in zone 1 has no room for or no
 * business drawing:
 *
 * - **Ahead or behind.** The identity says which branch; it never says how it stands
 *   against its upstream.
 * - **An operation in progress.** A half-finished rebase or merge is the one git state
 *   worth interrupting a reader for, and it is the reason this slot's tooltip exists.
 * - **A focused pane outside the project.** Zone 1 deliberately says nothing about a
 *   branch it cannot honestly attach to the directory in front of you, so the rail is
 *   the only place the project's branch is named at all — and it is still true, because
 *   the status is about the project rather than about the pane.
 *
 * A separate predicate rather than a condition written into the markup, because it is
 * the whole of the division between two zones that read one value. Written where a
 * reader looking at either zone can find it.
 */
export function railGitHasNews(git: api.RepoStatus, paneInProject: boolean): boolean {
  return (
    git.ahead > 0 || git.behind > 0 || git.operation_in_progress != null || !paneInProject
  );
}

export function gitRailTitle(git: api.RepoStatus): string {
  return [
    git.detached ? "Detached HEAD." : `On branch ${git.branch ?? "no branch"}.`,
    git.ahead > 0 ? `${git.ahead} ahead of the upstream.` : null,
    git.behind > 0 ? `${git.behind} behind it.` : null,
    git.operation_in_progress ? `A ${git.operation_in_progress} is in progress.` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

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
  return `The program named selection “${selection}”, not the clipboard; macOS has only one clipboard, so allowing this writes there instead.`;
}

/**
 * What "this machine" is actually worth as a claim.
 *
 * The host is whatever OSC 7 reported, and `local` means *nothing said otherwise* — not
 * *observed to be here*. An `ssh` into a box with no shell integration on the far side
 * emits OSC 52 through the tunnel and reports no host at all, so it arrives looking
 * exactly like a local script. That matters most at the checkbox, because it is the
 * difference between a standing answer about this laptop and one that also covers
 * whatever that laptop is currently logged in to. Said here rather than buried in
 * Settings: this is where the answer is given.
 *
 * A named remote host needs no caveat — something reported it, which is the evidence.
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
      className="row"
      style={{
        padding: "var(--sp-2) var(--sp-6)",
        background: "var(--tervin-block-hover)",
        fontSize: "var(--text-meta)",
        gap: "var(--sp-2)",
        flexWrap: "wrap",
      }}
    >
      <span className="dot dot-amber" aria-hidden="true" />
      <span
        className="col grow"
        style={{ textWrap: "pretty", minWidth: 240, gap: "var(--sp-1)" }}
      >
        <span>
          A program on {where} asked to write {request.bytes} bytes to the clipboard.
          {targetNote ? ` ${targetNote}` : ""}{" "}
          <code className="mono selectable" data-testid="clipboard-preview">
            {clipboardPreview(request.text)}
          </code>
        </span>
        {caveat && <span className="meta">{caveat}</span>}
      </span>
      <label className="row" style={{ gap: "var(--sp-1)", cursor: "pointer" }}>
        <input
          type="checkbox"
          data-testid="clipboard-remember"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
        />
        <span>Always allow from {where}</span>
      </label>
      {/* Neither button is styled as the expected one: this is a question about giving a
          program something, and a primary-coloured Allow is a recommendation Tervin is
          not in a position to make.

          Deny passes `false`, not `remember`. A ticked box and a pressed Deny contradict
          each other, and the contradiction is settled by the button — nobody grants a
          standing permission by refusing to use it. The store enforces the same rule on
          its own side; this is so the call site cannot be read the other way. */}
      <button
        className="btn btn-xs"
        data-testid="clipboard-deny"
        onClick={() => answer(request.id, false, false)}
      >
        Deny
      </button>
      <button
        className="btn btn-xs"
        data-testid="clipboard-allow"
        onClick={() => answer(request.id, true, remember)}
      >
        Allow
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ actions

/**
 * A fresh pane, in the given directory or the project root.
 *
 * "Fresh shell" until terminal profiles existed, and it is still that when no default
 * profile is set. With one set it is that profile: its program, arguments, environment
 * and appearance, so `⌘T` and the `+` open the terminal the user said they wanted
 * rather than a bare login shell they then have to change.
 *
 * The directory is decided here rather than by the profile whenever the caller named
 * one: splitting a pane in `~/src` means there.
 */
function makePane(cwd?: string): Pane {
  const state = useWorkspace.getState();
  const profile = defaultPaneFields(state);
  return {
    id: crypto.randomUUID(),
    title: "Shell",
    ...profile,
    cwd: cwd ?? profile.cwd ?? state.environment?.project_root ?? ".",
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
    profileId: source.profileId,
    themeId: source.themeId,
    fontFamily: source.fontFamily,
    fontSize: source.fontSize,
    remote: source.remote,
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
  const s = useWorkspace.getState();
  const tab = s.tabs.find((t) => t.id === tabId);
  if (!tab) return;

  const paneIds = tab.root ? listPanes(tab.root) : [];
  const running = runningInPanes(s, paneIds).map((r) => r.command);
  // Deduplicated: four panes on the same hookless shell is one fact about the tab, and
  // saying it four times makes the dialog look like it found four problems.
  const unobserved = [
    ...new Set(
      paneIds
        .map(paneObservability)
        .flatMap((o) => (o.kind === "unobserved" ? [o.reason] : [])),
    ),
  ];

  if (running.length === 0 && unobserved.length === 0) {
    s.closeTab(tabId);
    return;
  }
  // The name on the strip, not the tab's own: a dialog that asked about "Shell" while
  // the tab in front of it read "build" would be asking about a different tab.
  s.setPendingClose({
    scope: "tab",
    tabId,
    paneId: null,
    title: tabDisplayTitle(tab, s.panes),
    running,
    unobserved,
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
function requestClosePane(paneId: string): void {
  const s = useWorkspace.getState();
  const pane = s.panes[paneId];
  if (!pane) return;

  const running = runningInPanes(s, [paneId]).map((r) => r.command);
  const observability = paneObservability(paneId);
  const unobserved = observability.kind === "unobserved" ? [observability.reason] : [];

  if (running.length === 0 && unobserved.length === 0) {
    s.removePane(paneId);
    return;
  }

  const tabId = s.tabs.find((t) => t.root && listPanes(t.root).includes(paneId))?.id ?? "";
  s.setPendingClose({
    scope: "pane",
    tabId,
    paneId,
    // The pane's own name if it has one, then whatever its program last called itself,
    // and a plain word if neither. A dialog headed "Close ''?" names nothing.
    title: pane.name ?? pane.oscTitle ?? pane.title ?? "this pane",
    running,
    unobserved,
  });
}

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
 * contract, unchanged. A performable one consumes only when something happened.
 */
function dispatchBinding(binding: KeyBinding, pane: string | null): boolean {
  const performable = binding.performable === true;
  const outcome = dispatchAction(binding.action ?? binding.id, pane, binding.arg, performable);
  return performable ? outcome === "done" : outcome !== "unhandled";
}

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

  // The twelve surface moves, answered from the one list before the switch rather than
  // as twelve cases inside it. Written out, the pair that has to agree, the action id
  // and the surface it moves to, was a copied line away from disagreeing, and that is
  // the defect the one-list rule exists to stop. `keymap.ts` builds `DEFAULT_BINDINGS`'
  // surface rows and their `ACTION_STATUS` entries from the same twelve, so a surface
  // added to `SURFACES` is bound, statused and dispatched by that one edit.
  const moveTo = SURFACES.find((entry) => `surface.${entry.id}` === action);
  if (moveTo) {
    s.setSurface(moveTo.id);
    return "done";
  }

  switch (action) {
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
      // a second pane beside yours and ⌘⇧W closed both.
      //
      // The `+` button already branched correctly on `newButtonAction`, and does not
      // branch here: this is the binding named "New tab" rather than a preference about
      // what a button means, so it makes a tab whatever that preference says.
      s.addTab();
      s.addPane(makePane());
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
    case "tab.close":
      if (s.activeTabId) {
        requestCloseTab(s.activeTabId);
        return "done";
      }
      if (!performable) s.pushNotice(t("app.notice.noTabToClose"));
      return "held";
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
      const index = s.tabs.findIndex((t) => t.id === s.activeTabId);
      const target = index + (action === "tab.move.next" ? 1 : -1);
      if (index < 0 || target < 0 || target >= s.tabs.length) return "held";
      s.moveTab(s.tabs[index]!.id, target);
      return "done";
    }
    // The tab at a position on the strip, counted from 1 in strip order — the argument
    // a user-authored binding carries, since no stock row could name one. The surfaces
    // own ⌘1–7, so without this no tab has a numbered chord at all.
    case "tab.goto": {
      const position = Number(arg);
      const tab = Number.isInteger(position) && position >= 1 ? s.tabs[position - 1] : undefined;
      if (!tab) {
        if (!performable) {
          s.pushNotice(
            `No tab ${arg ?? ""} to go to; the strip has ${s.tabs.length}.`,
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
      // Saved commands, and connections, which have no text field of their own and so
      // had nothing else Escape could have reached even in principle.
      s.setSavedCommands(false);
      s.setConnections(false);
      // Escape is the cancel. Left out, the close question would keep `overlayOpen`
      // true — the terminal has given up the keyboard, so the one key that reliably
      // dismisses a dialog would be consumed here and do nothing.
      s.setPendingClose(null);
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
      s.setCompletionMenu({
        paneId: pane,
        line: currentLine(pane),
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
    case "inspector.toggle":
      s.toggleInspector();
      return "done";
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

    case "agent.stop":
      // Both halves say something, and the failing half used to say nothing at all.
      // ⌘. is a chord: pressed, released, and believed. A refusal swallowed here left
      // the turn running with the person who stopped it certain that they had, and no
      // event anywhere corrects that — an interrupt that never reached the runtime
      // produces none.
      if (s.activeThreadId)
        void api
          .threadInterrupt(s.activeThreadId)
          .catch((e) =>
            s.pushNotice(
              `The turn was not interrupted, so it is still running: ${describeError(e)}`,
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
    // `agent.approve` is deliberately absent, and `ACTION_STATUS` carries the sentence
    // a row shows instead of a chord. It switched surface here — under an approval
    // sheet that is already covering the screen whenever there is a request to answer —
    // so the keystroke was consumed, nothing was approved, and the product's one surface
    // whose whole point is that a gate is real said nothing at all.
    case "agent.profile":
      // The menu the key cap is drawn in, not Settings. Toggled rather than opened, so
      // the chord that summons it also dismisses it.
      s.setProfileMenu(!s.profileMenuOpen);
      return "done";

    // A toggle, because the chord is a way out of the mode as well as the way in — the
    // other being Escape. Handled either way, including the refusal: the pane says why it
    // declined, and a chord that fell through to the shell instead would send ⇧⌘Space
    // into whatever is running there.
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

    case "terminal.zoomIn":
      s.setAppearance({ fontSize: Math.min(s.appearance.fontSize + 1, 32) });
      return "done";
    case "terminal.zoomOut":
      s.setAppearance({ fontSize: Math.max(s.appearance.fontSize - 1, 9) });
      return "done";
    case "terminal.zoomReset":
      s.setAppearance({ fontSize: 13 });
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
      title: "Open a project",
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
  if (!root) return "no project";
  const parts = root.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? root;
}

export function shortenPath(path: string): string {
  if (!path) return "";
  const parts = path.split("/").filter(Boolean);
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`;
}

/**
 * The focused pane's directory as one line of rail, and what it is to the open project.
 *
 * The root follows the focused pane and resolves to the *enclosing repository*, so the
 * two are equal only at the top of a tree: below it the rail names a directory nothing
 * else in the window names, which is the one place spec 36 requires that to be legible
 * as a different fact rather than as a contradiction.
 *
 * `shortenPath` alone cannot carry it. `…/crates/parser` names no project, and the same
 * two segments under a second checkout produce the same line — which is exactly the
 * confusion the spec exists for. A directory inside the root is drawn from the root's
 * own name down instead, `tervin/crates/parser`, which says which tree the tail hangs
 * from and still spends no width on the leading directories the user already knows. The
 * elision is `shortenPath`'s rule kept — the last two segments — because `.truncate`
 * takes the *end* of a line, and the end is the segment that says which directory this
 * is.
 *
 * The `title` is the absolute path and then the relationship in a sentence, since the
 * whole path is what this slot is for. A remote pane gets neither the relative form nor
 * the sentence: its directory is a path on the other machine, and resolving it against
 * this machine's project root would answer about a tree nobody is in — the reason
 * `followFocusedPane` refuses to ask the question at all for a remote pane.
 */
export function railDirectory(
  cwd: string | null,
  root: string | null,
  remote: boolean,
): { text: string; title: string } {
  // A pane with no directory of its own falls back to the project root, which is the
  // only directory the window can honestly say the next command runs in.
  const where = cwd ?? root;
  if (!where) return { text: "", title: "No directory" };
  if (remote || !root) return { text: shortenPath(where), title: where };
  if (where === root) return { text: shortenPath(where), title: `${where}\nThe project root.` };
  // The trailing separator is what makes this containment rather than a prefix match:
  // `/src/tervin-testbed` starts with `/src/tervin` and is a different repository.
  if (!where.startsWith(`${root}/`)) {
    // Ordinary rather than an error, and said without colour for that reason: the host
    // refuses to re-root the window at `/`, at the home directory, or inside a worktree
    // it cut for a Thread, and a pane in one of those keeps the project it came from.
    return { text: shortenPath(where), title: `${where}\nOutside the project root ${root}.` };
  }
  const inside = where
    .slice(root.length + 1)
    .split("/")
    .filter(Boolean);
  const name = root.split("/").filter(Boolean).pop() ?? root;
  const tail = inside.length > 2 ? ["…", ...inside.slice(-2)] : inside;
  return {
    text: [name, ...tail].join("/"),
    title: `${where}\nInside the project root ${root}.`,
  };
}
