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

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import * as api from "./lib/api";
import { open } from "@tauri-apps/plugin-dialog";
import {
  activeChromeId,
  activeThreadCount,
  approvalSheetOpen,
  defaultPaneFields,
  describeError,
  describeHost,
  inspectorVisible,
  keyContextFor,
  NO_INSPECTOR_ON_AGENTS,
  onboardingVisible,
  overlayOpen,
  profileAppearance,
  runningInPanes,
  runningTasks,
  tabDisplayTitle,
  tabFullTitle,
  threadsAwaitingPlan,
  pendingDecisions,
  threadsNeedingUser,
  TOO_NARROW_FOR_INSPECTOR,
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
import { disclosureRailLabel, disclosureRailTitle } from "./lib/disclosure";
import { containTab } from "./lib/focustrap";
import { beginReorderDrag } from "./lib/reorder";
import { t } from "./lib/strings";
import { threadStatus, tierLabel, tierRung } from "./lib/threadstate";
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
  toggleScrollback,
  useAltScreen,
  writeToPane,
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
import { PaneTree } from "./components/PaneTree";
import { SearchOverlay } from "./components/SearchOverlay";
import { Mark, SearchGlyph } from "./components/Mark";
import { ThreadPanel, profileRows, shadowedProfileNote } from "./components/ThreadPanel";
import { ReviewPanel } from "./components/ReviewPanel";
import { ApprovalSheet } from "./components/ApprovalSheet";
import { ContextInspector } from "./components/ContextInspector";
import { CommandPalette } from "./components/CommandPalette";
import { UniversalSearch } from "./components/UniversalSearch";
import { KeyReference } from "./components/KeyReference";
import { AppMenu } from "./components/AppMenu";
import { SettingsPanel } from "./components/SettingsPanel";
import { AgentDeck, AgentsHeader, BackgroundWork } from "./components/AgentDeck";
import { ApprovalInbox } from "./components/ApprovalInbox";
// The tab strip's finished marker and a Block's own row have to agree about what
// "failed" looks like, so they read the status through the same function — and the
// same for a program's OSC 9;4 progress, whose wording the strip must not re-derive.
import { progressLabel, progressTitle, toneForStatus } from "./components/BlocksPanel";
import { PlanSurface } from "./components/PlanSurface";
import { DebugSurface } from "./components/DebugSurface";
import { TasksSurface } from "./components/TasksSurface";
import { HistorySurface } from "./components/HistorySurface";
import { LedgerSurface } from "./components/LedgerSurface";
import { FileExplorer, type ExplorerSurface } from "./components/FileExplorer";
import { beginAxisDrag } from "./lib/drag";
import { ConnectionsPanel } from "./components/ConnectionsPanel";
import { SavedCommands } from "./components/SavedCommands";
import { WorkspaceDirectory } from "./components/WorkspaceDirectory";
import { Onboarding } from "./components/Onboarding";
import { Shortcut } from "./components/Shortcut";
import { Notebook } from "./components/Notebook";
import { Workflows } from "./components/Workflows";
import { MarkdownView } from "./components/MarkdownView";
import { CommandHistory } from "./components/CommandHistory";
import { PasteHistory } from "./components/PasteHistory";
import { UnicodePicker } from "./components/UnicodePicker";
import { DirectoryJump } from "./components/DirectoryJump";
import { CompletionMenu } from "./components/CompletionMenu";
import { GitPanel } from "./components/GitPanel";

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
 * The surfaces, in the order the switcher shows them.
 *
 * Exported because the palette lists them too, and it used to list them from a literal
 * of its own: that copy had four members to this one's five, so History — bound to ⌘5,
 * in `ACTION_STATUS`, and in the nav below — was the one surface a search could not
 * find. Two lists cannot disagree if there is one. That is why adding Debug and Tasks
 * here is the whole of adding them to the palette as well.
 */
export const SURFACES: { id: Surface; label: string }[] = [
  { id: "terminal", label: "Terminal" },
  // Second, and the redesign's own order. Agents moved up past Plan because the
  // question this surface answers — *what is waiting on you* — is the one with a
  // deadline attached: an ACP agent waits indefinitely, and a Claude Code hook waits
  // about three and a half seconds. A plan does not go stale while you read it.
  { id: "agents", label: "Agents" },
  // Third, which is a promotion from last. The Ledger is what somebody opens to find
  // out what actually happened, and the redesign puts it beside the surface that shows
  // what is happening now rather than at the far end of the row with the archives.
  { id: "ledger", label: "Ledger" },
  { id: "review", label: "Review" },
  { id: "plan", label: "Plan" },
  // Tasks was here, on ⌘6, and is out of the dock on request while the redesign is
  // being looked at. Its chord goes with it in `keymap.ts` rather than being left
  // bound: a surface reachable by a chord and named nowhere is precisely the defect
  // this one-list rule exists to prevent, and CLAUDE.md records it happening to
  // History. `TasksSurface` is still built and still renders when something sets the
  // surface, so restoring it is one line here and one in the keymap.
  //
  // ⌘6 is deliberately left unused rather than renumbering Debug and History down a
  // rung. This is a temporary removal, and renumbering would move two chords people
  // have learned, twice — once now and once on the way back.
  { id: "debug", label: "Debug" },
  // Last, and still here. The redesign's dock has seven items and History is not one of
  // them — but an omission from a mockup is not a decision to delete a surface, and this
  // one holds prompt history and its search, which the Ledger does not: the Ledger is
  // what ran, and this is what was asked. Removing it would re-create by hand the exact
  // defect CLAUDE.md records — History being the one surface a search could not find.
  { id: "history", label: "History" },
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
 * borders and xterm's 15px scrollbar gutter (33).
 */
const INSPECTOR_FIXED_CHROME = 405;

/**
 * A vertical tab strip's width plus nothing else — it draws no border and no fill.
 *
 * The literal is `TabStrip`'s own, and the two have to move together: a strip that got
 * wider without this would take the extra out of the well.
 */
const TAB_STRIP_W = 168;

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
 *
 * The two columns are the Terminal surface's, and they are counted whatever surface is
 * showing on purpose: a threshold that changed as the user walked between surfaces would
 * open and close the column under them, and over-closing is the direction this threshold
 * has always erred in.
 */
function inspectorMinWidth(appearance: Appearance, listColumnWidth: number): number {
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
  return Math.ceil(INSPECTOR_FIXED_CHROME + well + tabs + explorer);
}

/**
 * Below this width the supporting column hides entirely.
 *
 * Collapse, never squeeze: a two-column compromise at 700px gives two unusable
 * columns instead of one good one.
 */
const NARROW = 860;

export default function App() {
  const s = useWorkspace();
  const bootstrapped = useRef(false);
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW);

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
  const inspectorMin = inspectorMinWidth(s.appearance, s.listColumnWidth);

  useEffect(() => {
    const onResize = () => {
      setNarrow(window.innerWidth < NARROW);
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

      // Last, and after the pane, which is the whole of what makes the flow skippable.
      // Escape at any step has to land in a working terminal, and the cheapest way to
      // guarantee that is for the terminal to already be there — the overlay is then
      // only ever in front of a session that is running, and dismissing it uncovers
      // rather than starts one. Asked here rather than in the `Promise.all` above for
      // the same reason: onboarding must never be the thing racing the first pane.
      await s.openOnboardingIfUnseen();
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
      // and it left every waiter hanging: a step sequence or a zellij row held for
      // approval and then approved from the banner sat there having done nothing.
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
      api.on<api.Task>(api.TASK_EVENT, (task) => store().noteTaskChanged(task)),
      // `agents.toml` or `mcp.json` changed under the running app. The host has already
      // decided what to keep — a file that does not parse leaves the configuration in
      // force and arrives here with `applied: false` — so this refetches only when
      // something actually moved, and otherwise just says what happened.
      api.on<api.ConfigReloaded>("config://reloaded", (p) => {
        if (p.notice) store().pushNotice(p.notice);
        if (p.file === "profiles" && p.applied) void store().refreshAgentProfiles();
        if (p.file === "terminals" && p.applied) void store().refreshTerminalProfiles();
      }),
      api.on<{ title: string; body: string }>("pane://notification", (p) => {
        // Shown in Tervin's own notice rail rather than raised as a system
        // notification: a process asking for one is not the same as the person
        // wanting one, and the request can arrive from a remote host.
        store().pushNotice(
          [p.title, p.body].filter(Boolean).join(": ") || "A program sent a notification.",
        );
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
    <div className="col" style={{ height: "100%", background: "var(--tervin-bg)" }}>
      <TopBar keymap={keymap} waitingCount={waiting.length} />

      {/*
        Zone 2, the surface area: the only region that grows, and the only one that may.
        `.grow` carries `flex: 1` with `min-width: 0` and `min-height: 0`, and the
        `min-height` is the load-bearing half — a flex item defaults to `min-height: auto`,
        which refuses to shrink below its content, so 400 lines of output in a pane would
        push the status rail off the bottom of a window that cannot scroll to reach it.

        The padding and the gap are one number (`--surface-pad`) because the gutter
        between the canvas and the inspector should read like the gutter between the
        canvas and the window. The gap draws exactly when zone 4 is open, which is the
        only time this row has two flex items in it: one surface is on screen at a time,
        and the others are `display: none` or unmounted, neither of which is a flex item.
      */}
      <main
        className="grow"
        data-testid="surface-area"
        // The one landmark that holds whatever surface is on screen. Named for the
        // switcher's own word so the rotor's landmark list and the bar's nav agree:
        // "Surface" is the noun the nav labels are, and a `main` announced as "main"
        // alone would be the least useful entry in the list.
        aria-label="Surface"
        style={{
          display: "flex",
          minHeight: 0,
          minWidth: 0,
          padding: "var(--surface-pad)",
          gap: "var(--surface-pad)",
        }}
      >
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
        {s.surface === "plan" && <PlanSurface narrow={narrow} />}
        {s.surface === "agents" && <AgentsSurface />}
        {s.surface === "review" && <ReviewSurface narrow={narrow} />}
        {/* `DebugSurface` takes no `narrow`, and it is the only surface here that does
            not: it is the log stacked over the dock at every width, so there is no
            supporting column to collapse and a prop that decided nothing would read as a
            two-column surface that had forgotten to become one. `TasksSurface` is a
            `TwoColumn` like the four above it and collapses at the same threshold. */}
        {s.surface === "debug" && <DebugSurface />}
        {s.surface === "tasks" && <TasksSurface narrow={narrow} />}
        {s.surface === "ledger" && <LedgerSurface narrow={narrow} />}
        {s.surface === "history" && <HistorySurface narrow={narrow} />}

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
      </main>

      {/* Between zone 2 and the footer, and outside both of them.

          A notice is an interruption, not a zone: it is full-bleed for the same reason
          the status rail is, it is absent whenever there is nothing to say, and it takes
          its space from the only region that grows — so it can never shorten the top bar
          or push the rail off the bottom. Inside zone 2 it would be a *column* beside the
          terminal, since zone 2 is a row, and making it a band there would mean nesting a
          second column that has to re-establish `min-height: 0` at both levels for the
          rail to survive a long run of output.

          It sat directly under the top bar until the redesign moved it here, and the move
          is worth its own sentence because the old position had an argument too. What
          changed is where the eye already is: every one of these sentences is written by
          something the user just did, and what they just did was in zone 2 or on the dock
          under it. A sentence about a press, drawn at the opposite end of the window from
          the press, is a sentence people report never seeing. Directly above the dock it
          is in the same glance as the control that wrote it.

          Always mounted, and empty when there is nothing to say. It used to be rendered
          only when it had a row in it, which draws the same pixels — an empty rail has no
          height and, below, no border — but is a different thing in the accessibility
          tree: a live region that arrives together with its first sentence is a new node
          rather than a change, and a screen reader watching for changes was not yet
          watching this one. */}
      <Notices />

      {s.appearance.keyHints && <KeyHintBar keymap={keymap} />}
      <StatusRail />

      {s.paletteOpen && (
        <CommandPalette onNewPane={() => useWorkspace.getState().addPane(makePane())} />
      )}
      {/* An overlay rather than a sixth surface. The nav and `Surface` are spec 15's
          five zones; searching is something you do over the workspace and leave, like
          the palette beside it, and it puts you back where you were. */}
      {s.universalSearchOpen && <UniversalSearch />}
      {s.settingsOpen && <SettingsPanel />}
      {s.connectionsOpen && <ConnectionsOverlay />}
      {s.savedCommandsOpen && <SavedCommands />}
      {s.workspaceDirOpen && <WorkspaceDirectory />}
      {/* First run. An overlay for the same reason universal search is one, and last of
          the workspace's own overlays because it is the only one that can be up before
          the user has asked for anything — the terminal behind it is already running.

          Drawn through `onboardingVisible` and not the flag: this is the highest dialog
          in the product, so it steps aside for a pending approval rather than covering
          the question the app is waiting on. See the derivation for why it yields
          instead of closing. */}
      {onboardingVisible(s) && <Onboarding />}
      {s.workflowsOpen && <Workflows />}
      {s.notebooksOpen && <Notebook />}
      {s.markdownFile !== null && <MarkdownView />}
      {s.commandHistoryOpen && <CommandHistory />}
      {s.pasteHistoryOpen && <PasteHistory />}
      {s.unicodePickerOpen && <UnicodePicker />}
      {s.directoryJumpOpen && <DirectoryJump />}
      {s.completionMenu && <CompletionMenu subject={s.completionMenu} />}
      {s.referenceOpen && <KeyReference />}
      {/* Derived, so that a request the user moved into the inspector cannot end up
          with two renderings on screen or none at all. */}
      {approvalSheetOpen(s) && <ApprovalSheet />}
      {s.pendingClose && <CloseDialog pending={s.pendingClose} />}
    </div>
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
function withChord(keymap: Keymap, label: string, action: string): string {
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
                  borderRadius: "var(--radius-control)",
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
 * Terminal: tab strip plus the pane tree. One column, full width.
 *
 * **A tab's panes mount the first time it is shown, and are never unmounted again.**
 * This is not a rendering optimisation missed — it is the opposite, and it is what
 * makes a background command possible at all. `TerminalPane`'s cleanup closes the PTY,
 * so a tab rendered only while selected loses its shell the moment you switch away: a
 * build started in one tab was killed by moving to another, and the Blocks list could
 * never hold a running row because reaching it unmounted the pane that was running.
 *
 * Mounting is deferred to first view rather than done for every tab up front, and the
 * reason is measured rather than theoretical: concurrent login shells contend badly on
 * a real machine — `crates/tervin-app/tests/blocks_end_to_end.rs` has eight of them,
 * two of which sat for thirty seconds without drawing a prompt. Restoring twelve tabs
 * must not begin with twelve `zsh -l` at once, and a tab nobody has opened has nothing
 * running to preserve.
 *
 * The cost of what does stay mounted is real and worth naming: N terminals hold N
 * scrollback buffers and N renderer contexts, and a browser drops the oldest WebGL
 * context somewhere around sixteen. `TerminalPane` already survives that — it disposes
 * the addon on context loss and falls back to the DOM renderer for that pane.
 *
 * `display: none` rather than an off-screen position, so a hidden pane measures zero,
 * `safeFit` declines to resize it, and its shell is never told about a size change it
 * cannot see. `ResizeObserver` fires again when the box comes back, which is the fit.
 */
function TerminalSurface({ visible }: { visible: boolean }) {
  const s = useWorkspace();
  const keymap = useKeymap();
  const { tabBarPosition, explorerVisible, explorerSide } = s.appearance;
  const tabsVertical = tabBarPosition === "left" || tabBarPosition === "right";
  const activeTab = s.tabs.find((t) => t.id === s.activeTabId);

  // Tabs that have been on screen. A ref rather than state, and written during render
  // rather than in an effect, because it must be true *for this render*: deciding it
  // afterwards would leave a newly selected tab blank for a frame while its terminal
  // mounted. Writing it is idempotent, so a double-invoked render changes nothing.
  const everShown = useRef(new Set<string>());
  if (visible && s.activeTabId) everShown.current.add(s.activeTabId);
  // A closed tab's id is never coming back — pane and tab ids are generated per run.
  for (const id of everShown.current) {
    if (!s.tabs.some((t) => t.id === id)) everShown.current.delete(id);
  }

  const panes = (
    <div
      className="grow"
      style={{
        display: "flex",
        // Stretch, not centre: centring leaves the divider colour showing as bands
        // above and below each pane.
        alignItems: "stretch",
        minHeight: 0,
        minWidth: 0,
        background: "var(--tervin-line)",
        position: "relative",
      }}
    >
      {s.searchOpen && <SearchOverlay paneId={activeTab?.activePaneId ?? null} />}
      {!activeTab?.root && (
        <div className="empty">
          {/* The chord is the useful half of this sentence, so it is read from the
              binding rather than written here. Unbound, the sentence says where the
              action still is instead of naming a key that does nothing: the palette
              is reachable from the top bar whatever its own chord is. This used to
              be that branch written out by hand, one of a kind in the product;
              `Shortcut` is the same decision made in one place for the eleven empty
              states spec 20.13 puts a route on. */}
          No panes open.{" "}
          <Shortcut action="pane.new" otherwise="New pane in the command palette" /> opens
          one.
        </div>
      )}
      {s.tabs.map((tab) => {
        if (!tab.root || !everShown.current.has(tab.id)) return null;
        const shown = visible && tab.id === s.activeTabId;
        return (
          <div
            key={tab.id}
            style={{ display: shown ? "flex" : "none", flex: 1, minWidth: 0, minHeight: 0 }}
          >
            <PaneTree
              node={tab.root}
              // Null for a tab nobody is looking at, and for every tab while another
              // surface is up. `TerminalPane` calls `term.focus()` on the active pane,
              // and a hidden pane taking focus would send what you type in the History
              // search box to a shell.
              activePaneId={shown ? tab.activePaneId : null}
              zoomedPaneId={tab.zoomedPaneId}
              onFocus={s.setActivePane}
              onResize={s.resizeFocusedSplit}
              onMoveDivider={s.moveFocusedDivider}
            />
          </div>
        );
      })}
    </div>
  );

  // The panes and the line under them, inside the rectangle that says where the terminal
  // stops and the workspace starts.
  //
  // One frame per window rather than one per pane: a split is four wells inside this, and
  // what it is drawing a boundary around is *the terminal*. `base.css` carries the whole
  // argument — the corner, the two accent hairlines, the gutter's ground, and the three
  // properties this element and every ancestor of it may never grow, which is the reason
  // no fade may ever be added here.
  //
  // It is also what makes the four tab positions one arrangement: the hint belongs to the
  // terminal rather than to the strip, so with the strip at the bottom it still has to
  // sit above it and under the panes.
  const well = (
    <div className="workspace-frame" data-testid="workspace-frame">
      {panes}
      <FrameHint keymap={keymap} />
    </div>
  );

  // One layout for all four tab positions: the strip and the panes go in a row or a
  // column, in one order or the other. A branch per side would drift out of step.
  const withTabs = (
    <div
      className={tabsVertical ? "row grow" : "col grow"}
      style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}
    >
      {tabBarPosition === "top" || tabBarPosition === "left" ? (
        <>
          <TabStrip />
          {well}
        </>
      ) : (
        <>
          {well}
          <TabStrip />
        </>
      )}
    </div>
  );

  if (!explorerVisible) return withTabs;

  return (
    <div className="row grow" style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}>
      {explorerSide === "left" ? (
        <>
          <ExplorerColumn where="terminal" />
          {withTabs}
        </>
      ) : (
        <>
          {withTabs}
          <ExplorerColumn where="terminal" />
        </>
      )}
    </div>
  );
}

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
function ExplorerColumn({ where }: { where: ExplorerSurface }) {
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
 * Review: what the repository looks like, then what changed.
 *
 * `GitPanel` reports branch, upstream divergence, and any operation in progress — a
 * rebase or merge changes what a commit means, so it belongs beside the diff rather than
 * behind it. It had been written and left unreachable, which a reachability test caught.
 */
function ReviewSurface({ narrow }: { narrow: boolean }) {
  const s = useWorkspace();
  return (
    <TwoColumn
      narrow={narrow}
      listLabel="Repository"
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
      // Review's own inner column follows the surface's rule at the surface's own
      // threshold: below it there is one column for everything, and the changed-file
      // tree docks above the diff instead of standing beside it.
      right={<ReviewPanel narrow={narrow} />}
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
 * Agents: one full-width column, in five zones down the page.
 *
 * **It was two columns, and the redesign is why it is not.** The Deck sat in a resizable
 * left column with the selected Thread's timeline beside it, which put the two things a
 * reader comes here for — the questions waiting on them, and the list of agents — into a
 * third of the window, under a `Threads` panel header, with the decisions queue scrolling
 * away above the list. The design draws them as one column at full width and the reason
 * is what each zone is: the surface header, then everything held, then the agents, then
 * one composer under all of it.
 *
 * ```
 *   header              agents · how many need you · New Thread
 *   needs your answer   accent-edged, ordered by what they reach
 *   the agents          hairline rows — or one Thread's timeline, in their place
 *   Tervin's own work   only where there is any
 *   composer            pinned, whichever of the two is above it
 * ```
 *
 * The reference build's title is `2 of 4 agents need you` and both numbers are seeded
 * into the prototype. `agentsHeading` derives them from the Threads this workspace has,
 * through the same partition the top bar's waiting chip counts with.
 *
 * ## Where the Thread timeline went
 *
 * There is no second column for it, so opening a Thread **replaces the agent list** with
 * that Thread's timeline and the header offers the way back. The alternative — pushing
 * the timeline over the whole surface as a detail view — was declined for one reason: it
 * would take the accent-edged queue of held decisions off screen, and a request nobody
 * can see while they read an agent's transcript is a request answered late. The queue and
 * the header are above both, always.
 *
 * Closing the timeline does **not** deselect the agent. Selecting is what the composer
 * sends to; showing is what the middle zone draws. They were one act while the timeline
 * had a column that was always there, and separating them is what lets a reader go back
 * to the list and keep replying to the agent they were reading.
 *
 * `narrow` is gone with the second column. There is nothing to collapse at 720px, which
 * is the same answer Plan and Tasks reached when the redesign made them one column.
 */
function AgentsSurface() {
  const s = useWorkspace();
  /**
   * The Thread whose timeline the reader has closed, or null.
   *
   * State about *this view* and not about the workspace, which is why it is here and not
   * in the store: it is answering "am I reading the list or a transcript", and leaving
   * the surface ends the question. It holds the Thread's id rather than a bool so that
   * selecting a different agent opens that one — a closed timeline is closed for the
   * Thread it was closed on, not for every Thread after it.
   */
  const [closed, setClosed] = useState<string | null>(null);
  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;
  const timeline = thread != null && closed !== thread.id;

  const body = (
    // `grow` and the two `min-*: 0` are the shape every surface here is a flex child of
    // `<main>` with: without them the column sizes to its content and the scroller inside
    // has nothing to clip against.
    <div
      className="col grow"
      style={{ gap: "var(--sp-4)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
    >
      <AgentsHeader
        trailing={
          timeline && (
            <button
              className="btn btn-ghost"
              style={{ flex: "none" }}
              data-testid="agents-close-timeline"
              onClick={() => setClosed(thread.id)}
              // Named for what the press does. It does not end the Thread, it does not
              // deselect it, and it does not stop anything — all three are things a
              // reader could reasonably fear from a control beside a running agent.
              title={
                `Show every agent again. "${thread.title}" keeps running, stays selected, ` +
                `and the composer below still sends to it.`
              }
            >
              All agents
            </button>
          )
        }
      />

      {/* Zone one, and above everything: the Deck lists *agents* and groups them by
          state; this lists *decisions*, and the two counts come apart in both directions
          — a Thread holding three requests is one agent and three questions, and a
          request with no Thread at all belongs to neither. Above rather than below
          because a queue that has to be scrolled to is a queue that is answered late,
          and the whole cost of a late answer is that the agent has stopped waiting. */}
      <ApprovalInbox />

      {timeline ? (
        // The timeline in the list's place, inside the same hairline box the list wears
        // so the swap is one thing becoming another rather than the surface changing
        // shape. It brings its own composer, which is why none is drawn under it.
        <div
          className="col grow"
          style={{
            minHeight: 0,
            border: "1px solid var(--tervin-hairline)",
            borderRadius: "var(--radius-panel)",
            overflow: "hidden",
          }}
        >
          <ThreadPanel />
        </div>
      ) : (
        <>
          {/* The one region that scrolls. The header and the queue above it are pinned,
              and so is the composer below — a list of agents is the only thing here long
              enough to need scrolling, and it is the thing a reader scrolls. */}
          <div className="col grow" style={{ overflow: "auto", minHeight: 0, gap: "var(--sp-4)" }}>
            <AgentDeck onOpen={() => setClosed(null)} />
            {/* Below the agents and outside their list. Not an agent, nothing to answer,
                and its own heading says so. */}
            <BackgroundWork />
          </div>
          <ThreadPanel zone="composer" />
        </>
      )}
    </div>
  );

  if (!s.appearance.explorerVisible) return body;

  // The same tree, on the surface where an agent's work is read. It was the terminal's
  // alone, and the reason it belongs here as well is what a click on a file now does:
  // it opens the file, so a reader following an agent's diff no longer has to leave the
  // agents to look at what was changed.
  //
  // One preference for both, not two. `explorerVisible` and `explorerSide` are answers to
  // "do I want a file tree, and which side" rather than to "on which surface", and ⇧⌘E
  // means the same thing wherever it is pressed. A second flag would be a second thing to
  // find in Settings and a second state to be wrong about.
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
 * Two columns with a draggable divider, collapsing to one when narrow.
 *
 * The supporting column hides entirely below the threshold and returns via a
 * button, rather than shrinking — squeezing produces two columns that are both
 * too small to use.
 */
export function TwoColumn({
  narrow,
  left,
  right,
  leftWidth,
  onResize,
  listLabel,
}: {
  narrow: boolean;
  left: React.ReactNode;
  right: React.ReactNode;
  leftWidth: number;
  onResize: (width: number) => void;
  listLabel: string;
}) {
  const [showLeft, setShowLeft] = useState(false);

  if (narrow) {
    return (
      <div className="col grow" style={{ minWidth: 0, minHeight: 0 }}>
        <div
          className="row"
          style={{
            padding: "var(--sp-2) var(--sp-6)",
            flex: "none",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          {/* Addressable, because in a narrow window the surface nav has collapsed to a
              button carrying the same word — so "the control that brings the list back"
              cannot be found by its label alone. */}
          <button
            className="btn"
            data-testid="twocolumn-toggle"
            onClick={() => setShowLeft((v) => !v)}
          >
            {showLeft ? "Back" : listLabel}
          </button>
        </div>
        <div className="grow" style={{ minHeight: 0, display: "flex", minWidth: 0 }}>
          {showLeft ? left : right}
        </div>
      </div>
    );
  }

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
const OFF_SCREEN: CSSProperties = {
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
function waitingPhrase(count: number): string {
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
function finishedElsewhere(finished: Record<string, FinishedBlock>): string {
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
 * Five surfaces carry one, and only while it is above zero — a badge that is always
 * present and sometimes says nothing teaches the eye to stop reading it, which is the
 * same argument the waiting chip is absent under.
 *
 * `title` is what a pointer asks for and `reads` is what the button is named with, so
 * they are one derivation: a tooltip and an accessible name that disagreed about what
 * a number counts would be two answers to one question.
 *
 * Terminal and Plan-less surfaces are absent from this table rather than returning
 * zero, and the two added with Debug and Tasks follow the same rule: `logErrors` is
 * cleared the moment Debug is on screen, so the badge is what arrived while you were
 * not looking rather than a running total of everything that has ever gone wrong.
 */
function badgeFor(
  surface: Surface,
  counts: {
    awaitingPlan: number;
    decisions: number;
    changed: number;
    runningTasks: number;
    logErrors: number;
  },
): { count: number; title: string; reads: string } | null {
  if (surface === "plan" && counts.awaitingPlan > 0) {
    return {
      count: counts.awaitingPlan,
      title: t("app.badge.plan"),
      reads: `${counts.awaitingPlan} waiting for your decision`,
    };
  }
  // Decisions, not Threads, and the swap is the same argument the Debug badge makes one
  // arm down. A count of what is *running* is lit for most of a working session — an
  // agent running is the ordinary state, not a call for attention — and a badge that is
  // usually lit is one people stop reading. A decision waiting is the opposite: it is the
  // one number in the bar with a clock on it, because an ACP agent waits as long as you
  // take and a Claude Code hook waits about three and a half seconds.
  //
  // `decisions` rather than Threads-in-a-waiting-state, because those are two different
  // numbers and this is the one a person can act on: a Thread holding three requests is
  // one agent and three questions, and a request with no Thread at all — a command you
  // typed that a rule held — belongs to no Thread's count.
  if (surface === "agents" && counts.decisions > 0) {
    return {
      count: counts.decisions,
      title: "Decisions waiting on you",
      reads: `${counts.decisions} decision${counts.decisions === 1 ? "" : "s"} waiting on you`,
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
  // Running, not every task the session has done. The surface lists the finished ones
  // too — a failed index walk is the row worth finding — but a badge counting them
  // would never go back down, and a badge that only climbs is a decoration.
  if (surface === "tasks" && counts.runningTasks > 0) {
    return {
      count: counts.runningTasks,
      title: "Background tasks running now",
      reads: `${counts.runningTasks} background task${counts.runningTasks === 1 ? "" : "s"} running now`,
    };
  }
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
function focusedPaneIsInProject(s: ReturnType<typeof useWorkspace.getState>): boolean {
  const paneId = s.tabs.find((x) => x.id === s.activeTabId)?.activePaneId ?? null;
  const paneCwd = paneId ? (s.panes[paneId]?.cwd ?? null) : null;
  const projectRoot = s.environment?.project_root ?? null;
  return (
    !paneCwd || !projectRoot || paneCwd === projectRoot || paneCwd.startsWith(projectRoot + "/")
  );
}

/**
 * Zone 1, and what the redesign took out of it.
 *
 * This bar used to hold the surface navigation, and losing it is the reason everything
 * else here could grow. The seven labels were 274.92px of rigid content in a bar that
 * `columns.test.ts` measured at 895.80px into the 626px a 720px window leaves it, and
 * every compromise in here was paid for by that arithmetic: the nav collapsed to one
 * button below `NARROW`, the Search button disappeared entirely, and the waiting chip
 * shortened its sentence to a count. All three are gone. The nav is the dock in zone 4,
 * the field is drawn at every width, and the bar no longer takes a `narrow` prop at all
 * because there is nothing left in it that changes with the window.
 *
 * What is here is four facts and two routes, left to right: which application, which
 * repository and branch, which agent, then — after the spacer — what is waiting on you,
 * and the way to everything else.
 */
function TopBar({ keymap, waitingCount }: { keymap: Keymap; waitingCount: number }) {
  const s = useWorkspace();
  // In the store rather than in this component, because ⇧⌘P opens it and `runAction`
  // has only the store to reach.
  const profileOpen = s.profileMenuOpen;
  const setProfileOpen = s.setProfileMenu;
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  // The branch, and only while the focused pane is somewhere it describes.
  //
  // `gitStatus` is the *project's* status: `git_status` confines the directory it is
  // asked about to the project root, which is a boundary spec 13 put there and not one
  // to widen for a label. So the status is about a repository that is still open while
  // the pane may have walked out of it — `cd ~`, and the bar went on naming a branch and
  // a changed count over a shell in a directory git has never heard of. The project's name
  // having gone
  // from beside it, there is nothing left to say *whose* branch that is, which makes a
  // wrong one worse than none.
  //
  // Saying nothing is the answer rather than asking git about the pane's own directory:
  // Tervin would have to reach outside the project to find out, and "no branch shown"
  // is a true statement about what this bar knows.
  const git = focusedPaneIsInProject(s) ? s.gitStatus : null;
  const profile = s.agents?.profiles.find((p) => p.id === s.activeProfileId);
  // The adapter's own id — `claude-code`, `acp`, `codex` — and not a prettier name,
  // because there is no table of prettier names to read and inventing one here would be
  // a second vocabulary for the same thing. Drawn in mono for the same reason it is not
  // title-cased: it is an identifier, and the design's chip draws identifiers in mono.
  const profileRuntime = profile?.runtime_id ?? null;
  const changed = git?.files.filter((f) => f.stage !== "untracked").length ?? 0;
  // Null when the action has been unbound, and each cap below is drawn only when there
  // is a chord to draw: a key cap is a bordered box, and an empty one is a control that
  // says nothing while looking like it should.
  const profileChord = keymap.keysFor("agent.profile");
  const paletteChord = keymap.keysFor("palette.open");
  const agentsChord = keymap.keysFor("surface.agents");

  // Any click outside closes the profile menu.
  useEffect(() => {
    if (!profileOpen) return;
    const close = () => setProfileOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [profileOpen, setProfileOpen]);

  // Opened by ⇧⌘P, the keyboard is wherever it was — in a pane, most likely. Focusing
  // the menu is what makes Tab walk its profiles rather than the document behind it,
  // and it is why the menu is in `overlayOpen`: without that the pane would take the
  // keyboard straight back.
  useEffect(() => {
    if (profileOpen) profileMenuRef.current?.focus();
  }, [profileOpen]);

  return (
    <header
      // `.zone-bar` is the paint and only the paint: a rule along the bottom edge and,
      // deliberately, no fill. The argument for the asymmetry with the status rail is
      // written beside the two rules in base.css, where a tidy would have to delete it.
      className="row zone-bar"
      // Named for the zone rather than for anything in it, because what reads it is the
      // visual harness: `tests/e2e/appearance.e2e.ts` crops this band out of a frame and
      // compares two of them. Every control in this bar already has a testid and the bar
      // itself had none, so the region a picture is taken of could only be selected by
      // class — which a scenario must not do: `.zone-bar` is paint.
      data-testid="zone-topbar"
      data-tauri-drag-region
      // A `<header>` here is the banner landmark, and naming it is what puts it in
      // VoiceOver's rotor as something other than "banner". The three landmarks in the
      // shell — this, the surface area and the status rail — are named for what they
      // hold rather than for where they sit, because the rotor lists them out of
      // position.
      aria-label="Command bar"
      style={{
        height: "var(--topbar-h)",
        flex: "none",
        // Room for the traffic lights under an overlay title bar. The design's own
        // left inset is 16, which is where the lockup would start in a window with no
        // system buttons over it; 84 is that inset plus the three of them.
        padding: "0 var(--dc-5) 0 84px",
        gap: "var(--dc-4)",
      }}
    >
      {/* Two targets, not one, and the split is the second correction to this control.
          They were three controls, became one, and are two: the mark and the git state
          raise different questions, so they cannot share a press. The mark is Tervin —
          "what can I do" — and opens the palette, which is also still the only route to
          *Open a different project*. The branch and the changed count are git state, and
          the surface those are questions about is the one that shows the diff.

          The branch is drawn at all only while the focused pane is inside the repository
          it describes; `paneInProject` above says why. So this second button is absent
          exactly when there would be nothing true for it to open Review about. */}
      <button
        className="lockup"
        data-testid="identity"
        onClick={() => s.setPalette(true)}
        title={[
          s.environment?.project_root ?? "No project",
          // "No git status" rather than "not a repository": `refreshGit` answers null
          // for a directory that is not a repository *and* for a call that failed, and
          // the two are not distinguishable from here.
          git
            ? git.detached
              ? "detached HEAD"
              : (git.branch ?? "no branch")
            : "No git status",
          changed > 0 ? `${changed} changed file${changed === 1 ? "" : "s"}` : null,
          "Opens the command palette.",
        ]
          .filter(Boolean)
          .join("\n")}
        // The border was overridden to `--tervin-raised` — a fill token, one level off
        // the page under Paper — which quietly deleted the outline on the widest control
        // in the bar. `.btn`'s own `--tervin-line` is the outline this and every other
        // shell button is meant to have.
        style={{ flex: "0 0 auto" }}
      >
        {/* The mark, and no project name beside it.
            The name was asked for as "maybe make this only the logo??", answered with a
            basename instead, and asked for a second time in the same words — so it is
            the logo now. What made the name worse than nothing is the second half of
            that report: the tag held a project the pane had left, so the widest control
            in the bar was the one most likely to be stating something untrue.

            Nothing is lost that was only here: the full path, the branch and the changed
            count are all in this button's `title`, and the file explorer beside the well
            names the directory it is showing. */}
        <Mark size={20} />
        {/* The wordmark, which is the redesign's and is not the project name that was
            taken out of this bar twice. It says Tervin — a fact about the application
            that cannot go stale — where the name that was removed said which project,
            and went on saying it after the focused pane had left. */}
        <span className="wordmark">tervin</span>
      </button>

      {git && (
        <button
          className="ctl"
          data-testid="identity-branch"
          onClick={() => s.setSurface("review")}
          title={[
            git.detached ? "detached HEAD" : (git.branch ?? "no branch"),
            changed > 0 ? `${changed} changed file${changed === 1 ? "" : "s"}` : null,
            "Opens Review.",
          ]
            .filter(Boolean)
            .join("\n")}
          // `flex` beside the `minWidth`, and without it the `minWidth` did nothing.
          // `.btn` is `flex: 0 0 auto`, so this button never shrank whatever its minimum
          // was, and the `.truncate` span inside it could never fire: the branch sat at
          // its 130px cap whatever the window was. Spec 20.14 measured the bar's rigid
          // content at 895.80px into the 626px a 720px window leaves it, which is drawn
          // past the window's right edge because nothing here wraps. Everything else in
          // this bar is rigid on purpose — `.nav-item` and `.chip-waiting` are both
          // `flex: 0 0 auto` and both say why — so this is the one control that can give
          // way. `0 1 auto` rather than `1 1 auto`: it gives way under pressure and does
          // not grow into space the bar would rather leave empty.
          style={{ minWidth: 0, flex: "0 1 auto" }}
        >
          {/* The repository's own name, and this is where the project name comes back
              into the bar — inside the control that is drawn only while the focused pane
              is actually inside the repository it describes. That guard is the whole of
              the objection the name was removed under: it was beside the mark, drawn
              unconditionally, and went on naming a project the pane had walked out of.
              Under `paneInProject` it is true exactly when the branch beside it is, and
              a branch with no repository named is the half of a fact. */}
          <span className="mono truncate" style={{ maxWidth: 120 }}>
            {projectName(s.environment?.project_root)}
          </span>
          <span className="ctl-split" aria-hidden="true" />
          <span className="mono truncate dim" style={{ maxWidth: 130 }}>
            {git.detached ? "detached" : (git.branch ?? "no branch")}
          </span>
          {/* The dirty count, inside the git control rather than beside it: how many
              files have changed is a fact about this branch, and it was already being
              read out of the same `gitStatus`. Amber because it is the one part of this
              control that is a state rather than a name. */}
          {changed > 0 && (
            <span className="row" style={{ gap: 3 }}>
              <span className="dot dot-amber" aria-hidden="true" />
              <span className="mono tabular tone-amber">{changed}</span>
            </span>
          )}
        </button>
      )}


      <div className="grow" />

      {/* The same sentence as the chip, and the only reason it is written twice: a chip
          that appears is a change nobody is told about. An agent stopping to ask a
          question is the one event in this product that has to reach someone who is
          not looking at the window, and until the notification work lands this region
          is the whole of that for a screen reader.

          Polite rather than assertive: the answer is a decision, not an alarm, and an
          assertive region would cut across whatever is being read at the moment an
          agent happens to stop. Empty while nothing is waiting — an empty live region
          announces nothing — and present in the document either way, which is what
          makes the arrival of the sentence an announcement rather than a new node no
          screen reader was watching. */}
      <span
        data-testid="waiting-announcement"
        role="status"
        // `role="status"` already implies this. Written out because the pair is what a
        // reader has to see to know the region is polite rather than assertive, and
        // because the role is the half that is easy to delete as decoration.
        aria-live="polite"
        style={OFF_SCREEN}
      >
        {waitingCount > 0 ? waitingPhrase(waitingCount) : ""}
      </span>

      {/* A command that ended somewhere the user is not looking.

          The second thing in this product that happens out of sight and matters, and the
          one live region a screen reader user gets that no sighted user needs: the tab
          strip's marker is how this is told to an eye, and a marker is a thing you have
          to be looking at. The terminal's own live region cannot cover it — xterm clears
          that region on blur, so the pane that just finished a build is precisely the
          pane not narrating it.

          Scoped to exactly what `finishedBlocks` already holds, which is deliberately not
          every command that ends: `noteBlockFinished` records nothing when the pane is on
          screen, because the shell has just printed the result where the user is already
          reading. That is the "worth interrupting for" line, drawn once in the store and
          read here rather than drawn a second time.

          Polite, for the reason the region above it is: a build that ended is news and
          not an alarm, and an assertive region would cut across whatever is being read —
          including the output of the build itself. */}
      <span data-testid="finished-announcement" role="status" aria-live="polite" style={OFF_SCREEN}>
        {finishedElsewhere(s.finishedBlocks)}
      </span>

      {/* Rendered only while something is actually waiting: a chip that is present
          and empty teaches the eye to stop reading it. No dot inside it — the whole
          control is amber, and a second amber mark in it would be decoration.

          **The whole sentence, at every width**, and that is a change this spec made
          rather than a rule it inherited. `.chip-waiting` is `flex: 0 0 auto` with
          `white-space: nowrap`, which is right — eliding the product's most consequential
          number to "3 agents waiting o…" would be worse than any layout — so its 156px is
          rigid, and below `NARROW` it used to shorten to `3 waiting` because at 720 the
          rigid bar measured past the window. That is no longer true: the nav above
          collapses to one button at the same threshold, which is worth 274.92px against
          the 77.76px the whole sentence costs over the count — and a shortening whose
          reason has gone is copy that changes with the window for no reason anyone can
          state. `design/columns.test.ts` measures that rather than leaving it as an
          argument. */}
      {waitingCount > 0 && (
        <button
          className="chip-waiting"
          data-testid="waiting-chip"
          onClick={() => s.setSurface("agents")}
          title={t("app.waiting.title")}
        >
          {/* The dot is the redesign's and does not pulse. A pulsing dot is what the
              template draws here and a looping animation is one of `docs/DESIGN.md`'s
              instant rejects — the chip's whole existence is the signal, it is drawn
              only while something is actually waiting, and a thing that moves forever
              in the corner of the eye is the interface asking to be noticed rather
              than saying something. */}
          <span className="dot dot-amber" aria-hidden="true" />
          {waitingPhrase(waitingCount)}
          {/* Where to go, on the control that says you need to. The chip and the dock's
              Agents item are the same destination, and this is the one that is in front
              of you at the moment it matters. */}
          {agentsChord && <kbd>{agentsChord}</kbd>}
        </button>
      )}

      {/* Agent profile: how multiple accounts and installs are switched. */}
      <div style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
        <button
          className="ctl"
          data-testid="agent-profile-button"
          onClick={() => setProfileOpen(!profileOpen)}
          title={withChord(keymap, t("app.profile.label"), "agent.profile")}
        >
          {/* Whether this profile is one the user marked sensitive. Amber against teal
              was the whole of it: the chip beside says the runtime and the profile's
              name, and neither of those changes when the mark is set. */}
          <span
            className={`dot ${profile?.sensitive ? "dot-amber" : "dot-teal"}`}
            role="img"
            aria-label={profile?.sensitive ? "sensitive profile" : "ordinary profile"}
          />
          {/* Which runtime, then which profile, in the design's two-part chip. The
              runtime is the adapter's own name and the profile is what the user called
              this install of it, and until this pass the bar showed only the second —
              so two profiles on two different runtimes were told apart by whatever the
              user happened to have typed. Absent when the registry has no tier for the
              runtime, which is a real state and reads as no claim rather than a wrong
              one. */}
          {profileRuntime && (
            <>
              <span className="mono dim truncate" style={{ maxWidth: 96 }}>
                {profileRuntime}
              </span>
              <span className="ctl-split" aria-hidden="true" />
            </>
          )}
          <span className="truncate" style={{ maxWidth: 130 }}>
            {profile?.name ?? "No agent"}
          </span>
          <span className="dim">▾</span>
        </button>

        {profileOpen && (
          <div
            ref={profileMenuRef}
            data-testid="agent-profile-menu"
            className="overlay-surface col"
            // A group rather than a `menu`: the ARIA menu pattern promises arrow-key
            // navigation and a roving tabindex, and this list is walked with Tab. A role
            // claiming keys that are not implemented is the interface equivalent of a
            // capability claimed on configuration.
            role="group"
            aria-label={t("app.profile.label")}
            // Focusable so the menu can hold the keyboard when a chord opened it; never
            // in the tab order, so Tab still walks the profiles rather than stopping here.
            tabIndex={-1}
            style={{
              position: "absolute",
              top: "calc(100% + 4px)",
              right: 0,
              width: 300,
              zIndex: 200,
            }}
          >
            <div
              className="row"
              style={{
                padding: "var(--sp-2) var(--sp-6)",
                borderBottom: "1px solid var(--tervin-line)",
              }}
            >
              <span className="label grow">{t("app.profile.label")}</span>
              {profileChord && <kbd>{profileChord}</kbd>}
            </div>
            {/* `profileRows` and not the list itself, because `agents.toml` can hold two
                profiles under one id and this menu is where React said so first:
                "Encountered two children with the same key, `codex`". Both rows are kept
                — the file has two and hiding one would leave nothing on screen saying so
                — and the second is refused, because every lookup that resolves a profile
                takes the first match. */}
            {profileRows(s.agents?.profiles ?? []).map(({ profile: p, key, shadowed }) => {
              // What the profile *is*, from the adapter it names rather than from the
              // shape of its own fields. An endpoint profile has no binary and no
              // environment, so the line below was blank for it and the row was a bare
              // name sitting between two agents that can edit files. Absent when the
              // profile names a runtime the registry has not got, which is a real state
              // and reads as no claim rather than as a wrong one.
              const tier = s.agents?.tiers?.[p.runtime_id];
              return (
              <button
                key={key}
                className="list-row"
                disabled={shadowed}
                title={shadowed ? shadowedProfileNote(p.id, s.agents?.profiles_path) : undefined}
                // A shadowed row is never the selected one: the selection resolves to the
                // first profile under this id, which is the row above.
                aria-selected={!shadowed && p.id === s.activeProfileId}
                onClick={() => {
                  s.setActiveProfile(p.id);
                  setProfileOpen(false);
                }}
              >
                {/* The same mark as the bar's, in the list it is chosen from — which is
                    where it matters most, because this is the moment it is being picked. */}
                <span
                  className={`dot ${p.sensitive ? "dot-amber" : "dot-teal"}`}
                  role="img"
                  aria-label={p.sensitive ? "sensitive profile" : "ordinary profile"}
                />
                <span className="col grow" style={{ gap: "var(--sp-0)" }}>
                  <span className="truncate" style={{ fontSize: "var(--text-control)" }}>
                    {p.name}
                  </span>
                  <span className="mono meta truncate">
                    {/* The address, for a profile that launches nothing: it is the only
                        thing an endpoint has to say which server a Thread would reach,
                        and two endpoints are otherwise told apart by their names alone. */}
                    {Object.entries(p.env)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(" ") ||
                      p.binary ||
                      p.endpoint ||
                      ""}
                  </span>
                </span>
                {tier && (
                  <span className="chip" title={tierLabel(tier)}>
                    {tierRung(tier)}
                  </span>
                )}
                {/* The word beside the refusal, because a row that is only dimmer is a
                    row somebody reads as "not chosen" rather than "cannot be chosen". */}
                {shadowed && <span className="meta">duplicate id</span>}
                {!shadowed && p.id === s.activeProfileId && <span className="tone-teal">✓</span>}
              </button>
              );
            })}
            <div className="row" style={{ padding: "var(--sp-2) var(--sp-6)" }}>
              <span className="meta grow">{t("app.profile.default")}</span>
              <button
                className="btn btn-xs"
                onClick={() => {
                  setProfileOpen(false);
                  s.setSettings(true);
                }}
              >
                Manage
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Drawn at every width now, and the collapse that used to take it is gone with
          the nav it was measured against. `columns.test.ts` had this bar's rigid content
          at 895.80px into the 626px a 720px window leaves — the seven nav labels were
          274.92px of that, and they are in the dock. What is left fits, so a control
          that disappeared at small widths does not have to.

          A button drawn as a field, which is the design's and is not a lie about what it
          is: pressing it opens the palette, where the typing happens. An `<input>` here
          would be a second place to type that forwards its first keystroke somewhere
          else, and the palette is the thing with the results in it. */}
      <button className="searchfield" data-testid="search-field" onClick={() => s.setPalette(true)}>
        <SearchGlyph />
        <span className="grow truncate dim" style={{ textAlign: "left" }}>
          Search commands
        </span>
        {paletteChord && <kbd>{paletteChord}</kbd>}
      </button>

    </header>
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
   * The selected tab's corner, and which of its four edges is left open.
   *
   * A tab wearing the well's fill is the near end of the well, so the edge that faces
   * the well carries no rule and the two corners on that edge are square — the shape
   * continues rather than stopping and starting again a pixel later. Which edge that is
   * follows the strip: the well is below a `top` strip and above a `bottom` one.
   *
   * A vertical strip keeps all four corners and all four edges. A tab down the side of
   * the window does not adjoin the well along an edge at all, so an opening in its
   * border would be a hole rather than a join.
   */
  const tabCorner = vertical
    ? "var(--radius-panel)"
    : position === "bottom"
      ? "0 0 var(--radius-panel) var(--radius-panel)"
      : "var(--radius-panel) var(--radius-panel) 0 0";
  /** The side of a selected tab the well continues through, and `null` where none does. */
  const openEdge = vertical ? null : position === "bottom" ? "top" : "bottom";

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
              // The bottom rung. It was a bare 1, which is a hairline's width used as a
              // gap — the one value on this axis that reads as a rule somebody forgot
              // to colour rather than as space between two tabs.
              gap: "var(--sp-0)",
            }
          : {
              height: "var(--tabstrip-h)",
              flex: "none",
              padding: "0 var(--sp-3)",
              // Five, which is the redesign's own gap between two tabs. It was zero, and
              // zero is what made this row read as one bar with divisions in it rather
              // than as tabs standing on the well: the active tab's three ruled sides had
              // its neighbour's transparent border pressed against them, so the shape the
              // fill and the corners describe had nothing around it to be a shape
              // *against*.
              gap: "var(--dc-1)",
              // The tabs are shorter than the strip and stand on its lower edge, which is
              // the edge the well begins at. That is what makes the selected tab and the
              // well one surface: its transparent bottom border meets the well's top with
              // no gap, and the pixel of strip left above every tab is what the shape is
              // read against. Centred — which is what `.row` gives — they floated, and the
              // join the open edge exists for was a join to nothing.
              //
              // A `bottom` strip is the same argument upside down: the well is above it,
              // so the tabs stand on their *top* edge and `openEdge` is already `"top"`.
              alignItems: position === "bottom" ? "flex-start" : "flex-end",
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
        const activity =
          anyBell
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
        // The same one-slot argument, for a program's OSC 9;4 progress.
        const progress = panes.map((id) => s.panes[id]?.progress).find(Boolean);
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
                height: vertical ? "var(--tabstrip-h)" : "var(--h-28)",
                padding: vertical ? "0 var(--sp-3)" : "0 var(--sp-6)",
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
                  // and dropping it lets the field take `--radius-control` like every
                  // other input.
                  border: "1px solid var(--tervin-accent)",
                  // The face comes from `.mono`, which carries the ligature setting
                  // too. Only the size is set here: a form control inherits neither
                  // from the strip around it.
                  fontSize: "var(--text-meta)",
                  // The inline rung, in a 29px strip. It was `calc(--tabstrip-h - 8px)`
                  // — 21, a height derived from the strip rather than chosen, and one
                  // pixel off the rung the rest of the product's small controls sit on.
                  padding: "0 var(--sp-1)",
                  height: "var(--h-22)",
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
              // One rung shorter than the strip in the horizontal arrangement, so the tab
              // stands on the well's edge with the strip showing above it — see
              // `alignItems` on the strip. A vertical strip has no well edge to stand on
              // and its tabs fill their rung.
              height: vertical ? "var(--tabstrip-h)" : "var(--h-28)",
              // 13px, which is the redesign's inset for a tab. It was 11 — `.btn`'s own,
              // chosen so a tab lined up with the buttons in the bar above it — and the
              // bar it was lining up with has since moved to the footer. What is beside a
              // tab now is another tab, and at 11 with a 5px gap between them the labels
              // ran together into one word.
              padding: vertical ? "0 var(--sp-3)" : "0 var(--sp-6)",
              gap: "var(--sp-2)",
              flex: "none",
              // Selection is weight, colour, the well's own fill and a rule around three
              // of its four sides.
              //
              // It was weight and colour alone, and the argument for that was a good one
              // — the label is monospaced, so 600 costs no width and nothing reserves
              // space for a mark that is not there. What the redesign adds is not
              // decoration on top of it: the fill is `--tervin-well`, the colour of the
              // rectangle directly below the strip, and the bottom edge is left
              // transparent so the two are one shape. That is the tab saying *this is
              // the well you are looking at*, which weight cannot say — with three tabs
              // open and the panes hidden behind another surface, weight alone left the
              // strip and the canvas as two unrelated rows.
              //
              // Vertical strips keep the fill and lose the seam: a tab down the left
              // side of the window does not adjoin the well along an edge, so an opening
              // in its border would be a hole rather than a join.
              background: selected ? "var(--tervin-well)" : "transparent",
              // One colour per side rather than a `border` shorthand and an override.
              // The two forms paint identically and read differently to CSSOM: a
              // shorthand holding a `var()` becomes a pending substitution the moment one
              // of its longhands disagrees, and every property it covers then serialises
              // as an empty string — so the three ruled sides would be asserted against
              // nothing and would pass however they were drawn.
              //
              // An unselected tab carries the same 1px in `transparent`, so gaining and
              // losing the rule does not move the tabs after it sideways.
              borderWidth: "1px",
              borderStyle: "solid",
              borderTopColor:
                selected && openEdge !== "top" ? "var(--tervin-line)" : "transparent",
              borderRightColor: selected ? "var(--tervin-line)" : "transparent",
              borderBottomColor:
                selected && openEdge !== "bottom" ? "var(--tervin-line)" : "transparent",
              borderLeftColor: selected ? "var(--tervin-line)" : "transparent",
              // `8px 8px 0 0` in the horizontal strip, which is the redesign's tab
              // corner: the two corners that meet the well are square because the well
              // continues through them.
              borderRadius: tabCorner,
              // Ink out of the well when the tab is wearing the well's fill, and out of
              // the chrome when it is not. Under Paper those are different colours and
              // the chrome's is near-black, which on the well is unreadable.
              color: selected ? "var(--tervin-well-ink)" : "var(--tervin-muted)",
              fontWeight: selected ? 600 : 400,
              fontFamily: "var(--font-mono)",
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
            {/* One slot, four things it can say, in the order they need answering.
                A bell outranks the rest: it is a program asking for someone now, and it
                is cleared by selecting the tab. A running command outranks a finish,
                which outranks an exit — the exit is a state the tab will stay in and can
                be read whenever, while the running one changes under you and the finish
                is news. Green is the resting state.

                The finished rung takes the Block's own status colour, undimmed, so the
                tab and the row in History cannot say different things about the same
                command. It is cleared the same way the bell is: by putting the pane where
                it happened back on screen. */}
            <span
              className={`dot ${
                anyBell
                  ? "dot-amber"
                  : running.length > 0
                    ? "dot-teal"
                    : finished
                      ? `dot-${toneForStatus(finished.status)} dot-unread`
                      : anyExited
                        ? "dot-muted"
                        : "dot-green"
              }`}
              style={{ width: 5, height: 5, flex: "0 0 5px" }}
              role={activity ? "img" : undefined}
              aria-label={activity}
              title={activity}
            />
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
            // would say the opposite on the one axis the eye reads a row by.
            height: vertical ? "var(--tabstrip-h)" : "var(--h-28)",
            padding: vertical ? "0 var(--sp-3)" : "0 var(--sp-6)",
            gap: "var(--sp-2)",
            flex: "none",
            background: "transparent",
            color: trailing.selected ? "var(--tervin-ink)" : "var(--tervin-muted)",
            fontWeight: trailing.selected ? 600 : 400,
            fontFamily: "var(--font-mono)",
            fontSize: "var(--text-control)",
            justifyContent: "flex-start",
          }}
        >
          {trailing.label}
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
        style={{
          flex: "none",
          width: "var(--h-26)",
          height: "var(--h-26)",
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
            // The shell rung, read rather than written: a menu item is a control and
            // spec 20.9 pins the set it may be one of.
            height: "var(--h-26)",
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
 * Three answers, and the third is the one that makes the other two worth drawing:
 *
 * - **A program owns the grid.** Nothing is being recorded, and the sentence says which
 *   command the shell reported starting when it knows of one. It never claims that
 *   command is the program on screen — see `AltScreenStrip`, which carries the same care.
 * - **The pane is not marking commands at all**, because nothing on the far side sends a
 *   prompt mark. `noBlocksReason` is the store's own record of that, set from
 *   `pane://integration`, and it is a different sentence from the one above: the first is
 *   temporary and this one lasts until a hook is installed.
 * - **Recording every line**, which is the resting state and the only one that may claim
 *   it, because it is drawn exactly when neither of the two refusals is.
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

  if (paneId === null) return null;

  // A capability is being withdrawn, rather than held. The two are one boolean because
  // they are treated as one thing everywhere below — the ink, the case and the tracking
  // all say "read this", and the resting state says none of them.
  const refusing = altScreen || Boolean(noBlocks);

  const note = altScreen
    ? running
      ? `${running} owns the grid: not recording`
      : "a program owns the grid: not recording"
    : noBlocks
      ? "not forming runs"
      : "recording every line";

  return (
    <span
      data-testid="recording-note"
      className="truncate"
      data-refusing={refusing || undefined}
      // The pane's own sentence, in full, for the one state that has more to say than a
      // tab row has room for. `noBlocksReason` is written by the backend and is a
      // sentence rather than a code, so it is shown as one rather than re-worded here.
      title={altScreen || !noBlocks ? undefined : noBlocks}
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
 * The actions zone 3's keyboard hint names, in the order it names them.
 *
 * Ids, not chords and not labels — everything a reader sees is looked up from the
 * binding in force. `inspector.toggle` read "Toggle Agents surface" while ⌘B switched
 * surface; it now opens zone 4 and its label says so, and this hint changed with the
 * keymap rather than being edited. A pair of literals here would have had to be found
 * and corrected instead, which is how the two stale chords in this repository's history
 * got written.
 */
const ZONE_HINT_ACTIONS = ["pane.split.right", "inspector.toggle"];

/**
 * The line at the foot of the terminal: what to press, in the zone it acts on.
 *
 * This replaced three ghost buttons — Split right, Split down and Zoom. The row is zone
 * 3's chrome and the well is the subject, so a row of controls at its end competes with
 * the thing the eye is meant to land on; and a button and a hint saying the same word
 * forty pixels apart is worse than either alone. Nothing became unreachable: all three
 * keep their chords, and all three are in the command palette with the chord printed
 * beside them. What is gone is the accent the Zoom control took while a pane was zoomed —
 * a zoomed pane fills its tab and the tab still counts the panes it is hiding, so the
 * state is still legible, but it is one signal fewer and saying so is cheaper than
 * discovering it.
 *
 * **It was drawn inside the tab strip and that was the mistake.** The argument above is
 * about *buttons* and it is still right; where it went wrong is that the replacement went
 * into the same row as the tab labels, where a sentence and a name compete and the
 * sentence wins on width. A screenshot settles it: with the explorer open the strip held
 * `⌘B Toggle cor` beside a tab reading `quintinbot…`, which is two truncations to teach
 * one key. At the foot of the frame the sentence has a row of its own, sits under the
 * thing it describes rather than beside the thing it does not, and the tabs get their
 * width back. The teaching is unchanged — chord and label, both, read from the binding in
 * force — because a bare `⌘D` teaches nobody what ⌘D does.
 *
 * An action with no chord is dropped rather than named without one: this is a sentence
 * about which key to press, so an entry with no key is not a shorter version of it. With
 * both unbound the row does not draw, which is why it is `flex: none` in the stack rather
 * than a reserved height — an empty bar under the terminal is a rule with nothing above
 * it to rule off.
 *
 * `data-testid` is still `zone-hint`. It names which zone the hint belongs to and that
 * has not changed; renaming it would only cost every test that reads it its history.
 */
function FrameHint({ keymap }: { keymap: Keymap }) {
  const bindings = keymap.all();
  const hints = ZONE_HINT_ACTIONS.map((id) => {
    const keys = keymap.keysFor(id);
    const label = bindings.find((b) => b.id === id)?.label;
    return keys && label ? { id, keys, label } : null;
  }).filter((hint): hint is { id: string; keys: string; label: string } => hint !== null);

  if (hints.length === 0) return null;

  return (
    <div className="frame-hint" data-testid="zone-hint">
      {hints.map((hint, i) => (
        <span key={hint.id} data-hint={hint.id}>
          {i > 0 && <span aria-hidden="true">· </span>}
          {/* `kbd` carries `--font-keycap`, which is the one stack that has ⌘ ⇧ ⌥ ⌃ in
              the same face as the letter beside them. The terminal's own `--font-mono` is
              the user's face and may have none of them. */}
          <kbd>{hint.keys}</kbd> {hint.label}
        </span>
      ))}
    </div>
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
 * From zellij, and the reason it can exist at all is that the keymap is data with
 * context scoping: the bar asks the same object the key handler resolves against, in
 * the same context, so it cannot name a chord that would not fire. Actions
 * `ACTION_STATUS` marks as reaching nothing are left out —
 * `keymap.ts` has the argument, and a row here would be the same fake parity in the
 * place a user is most likely to trust it.
 *
 * A row inside the bottom chrome rather than anything floating: `docs/DESIGN.md`'s
 * Layout section says "Nothing is fixed-position over terminal output", and this is a
 * thin bar the terminal is laid out above, not a thing laid over it.
 */
function KeyHintBar({ keymap }: { keymap: Keymap }) {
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
interface RailCost {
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
function railCost(thread: ThreadView | null): RailCost | null {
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
function formatTokens(n: number): string {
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
function railGitHasNews(git: api.RepoStatus, paneInProject: boolean): boolean {
  return (
    git.ahead > 0 || git.behind > 0 || git.operation_in_progress != null || !paneInProject
  );
}

function gitRailTitle(git: api.RepoStatus): string {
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
function formatUsd(n: number): string {
  if (n > 0 && n < 0.01) return "<$0.01";
  return `$${n.toFixed(2)}`;
}

/**
 * The line along the bottom, drawn once and visible from every surface.
 *
 * Its fields are the ones `spec_file.md:280-290` asks for, and every one of them is
 * derived on render: shell and cwd, the host where the pane reaches off this machine,
 * the branch, how many agents are running and how many are waiting, what background
 * work is in flight, the running session's mode and model, its state, and what it has
 * cost. Nothing here is stored, because the rail is on screen from every surface — a
 * value written down here would be the one a user goes on reading longest after it
 * stopped being true.
 *
 * **Two of the spec's slots draw nothing, and that is the feature.** *Remote latency*
 * is refused rather than missing — SSH exposes no round-trip time, so a number
 * labelled "latency" would be a measurement of something else (`api.ts`, on
 * `Reachability`). *Token and cost* draw only for a Thread that has emitted a
 * snapshot. An empty slot is the honest rendering of an empty fact.
 *
 * *Task progress* is the third, and it has a source now — spec 16.5's tasks — so it
 * draws while background work is running and not otherwise. What it still does not
 * draw is a number, for both producers Tervin has: a directory walk and a `DELETE`
 * each report their count once, at the end. So the slot names the work rather than
 * measuring it, and there is no denominator anywhere in the model for a bar to be
 * drawn from.
 *
 * **The new-lines affordance is not here, deliberately.** Output arriving while the
 * user is scrolled up is already announced by `BehindStrip`, inside the pane it
 * happened in, with the jump-to-bottom button an arm's length from where the eye
 * already is. Its counter is coalesced into an animation frame precisely so it does
 * not cost a React render per scrolled line; publishing that number into the store to
 * reach the rail would undo exactly that, for every keystroke of a `yes` loop, to move
 * a message further away from what it is about. Spec 15.5 asks for it in the rail; it
 * ships in the pane, and this is where that decision is written down.
 *
 * Exported for the test that mounts it beside the Deck row, the Plan chip and the
 * Thread header to prove one store update moves all four. It is the hardest of the
 * four to reach from outside — it belongs to the shell rather than to a surface — and
 * mounting the whole application to get at it would put a terminal in the test.
 */
/**
 * Surface navigation, in the footer rather than the top bar.
 *
 * The move is the redesign's, and it is the one structural change in it rather than a
 * rearrangement. Three things follow from where it now sits, and each is why the old
 * `<nav>` in the header could not simply be restyled.
 *
 * **The chord is drawn beside the label.** A dock item is 31px tall against the old bar
 * item's 24, which is what makes room for it — and the chord is the half of this control
 * that teaches. `⌘1`…`⌘8` were bound the whole time and discoverable only in the keymap
 * table; a person who found the nav found the click and never the key. `keysFor` is what
 * is read, so an unbound action draws no cap rather than a wrong one, and rebinding one
 * moves the label with it.
 *
 * **No collapse, and none needed.** The header's row of labels was measured against the
 * 720px minimum and did not fit — that is what `surface-collapsed` existed for, and what
 * cost the badges at narrow widths. The footer's rigid content is this dock and the
 * rail's inspector toggle; the status slots beside it are all `.truncate` and give way
 * first. So the eight items are drawn at every width the window permits, badges included,
 * and the honesty problem the collapse carried — a count that is only sometimes shown —
 * goes with it.
 *
 * **Settings is inside the dock and behind a divider.** It is not a ninth surface, and
 * the rule that made it a bar button rather than a nav label has not changed: it is a
 * dialog over wherever you are. The divider is what says so — same row, same shape,
 * separated — where the header put it at the far end of a different group entirely.
 */
function SurfaceDock() {
  const s = useWorkspace();
  // The hook rather than a prop, so `<StatusRail />` keeps the empty signature its four
  // test call sites render it with.
  const keymap = useKeymap();
  // Every badge input, derived here rather than passed in. The rail is the only caller
  // and derives its own counts for its own slots; two components reading the same store
  // is one answer twice, where a prop threaded through would be one answer and a copy.
  const counts = {
    awaitingPlan: threadsAwaitingPlan(s).length,
    decisions: pendingDecisions(s).length,
    changed: s.gitStatus?.files.filter((f) => f.stage !== "untracked").length ?? 0,
    runningTasks: runningTasks(s).length,
    logErrors: s.unseenLogErrors,
  };

  return (
    <nav className="dock" aria-label="Surfaces">
      {SURFACES.map((surface) => {
        // The badge and what it counts, derived as one pair rather than as five
        // conditional spans. Drawn as a bare count, which leaves the number saying
        // nothing on its own to anyone who cannot see which label it sits beside —
        // `reads` is the same fact written as the tail of a sentence, and it becomes the
        // button's accessible name so the count is heard as what it counts.
        const badge = badgeFor(surface.id, counts);
        const selected = s.surface === surface.id;
        // `⌘1` through `⌘8` in the shipped keymap, and null once an action is unbound.
        // Nothing is drawn for a null: a key cap is a bordered box, and an empty one is
        // a control that says nothing while looking like it should.
        const chord = keymap.keysFor(`surface.${surface.id}`);
        return (
          <button
            key={surface.id}
            className="dock-item"
            data-testid={`dock-${surface.id}`}
            aria-selected={selected}
            // Both, and neither is redundant. `aria-selected` is what the fill is drawn
            // from and what the switcher's tests read; `aria-current` is the attribute a
            // navigation landmark's items actually carry, and the one a screen reader
            // announces as "current page".
            aria-current={selected ? "page" : undefined}
            aria-label={badge ? `${surface.label}, ${badge.reads}` : undefined}
            title={chord ? `${surface.label} · ${chord}` : surface.label}
            onClick={() => s.setSurface(surface.id)}
          >
            {surface.label}
            {badge && (
              <span className="dock-badge" title={badge.title}>
                {badge.count}
              </span>
            )}
            {/* Instead of the badge, not beside it: the pair does not fit the floor
                `columns.test.ts` measures, and a count that is lit is worth more than a
                chord that is always true. Hidden from the accessible name because the
                chord is a pointer-and-eye affordance, and a screen reader announcing
                "Agents, 2 decisions waiting on you, Command 2" would be reading out a
                shortcut the platform already announces from the menu. */}
            {chord && !badge && (
              <span className="dock-chord" aria-hidden="true">
                {chord}
              </span>
            )}
          </button>
        );
      })}

      <span className="dock-divider" aria-hidden="true" />

      {/* The application menu, on this side of the divider with Settings and for the same
          reason: neither is a place to be. What it holds is the rows that are about
          Tervin rather than about what is in the window — which build this is, whether a
          newer release exists, and where the keyboard, the log and the documentation are.
          `AppMenu`'s own header argues the rows it deliberately does not have.

          **Here rather than in the command bar, and the reason is a measurement.** The
          lockup is where a platform puts an application menu and it is where this went
          first; `columns.test.ts` measures zone 1's rigid content at 605.01px into the
          622px a 720px window leaves it, so the bar has 17px of slack and the smallest
          control this product draws is a 32px square. The footer had 84px. A menu in the
          bar would have had to be paid for by shortening something that is already at its
          floor — which is the arithmetic that moved the navigation down here in the first
          place. */}
      <AppMenu keymap={keymap} />

      {/* Settings, in the dock and not of it. See the component header: it is a dialog
          over whatever surface you were on rather than a ninth place to be, so it takes
          an accent border when open rather than joining the selected set. */}
      <button
        className="dock-item"
        data-testid="settings-button"
        aria-pressed={s.settingsOpen}
        onClick={() => s.setSettings(true)}
        title={withChord(keymap, "Settings", "settings.open")}
        style={{
          borderColor: s.settingsOpen ? "var(--tervin-accent)" : undefined,
          color: s.settingsOpen ? "var(--tervin-accent)" : undefined,
        }}
      >
        Settings
      </button>
    </nav>
  );
}

export function StatusRail() {
  const s = useWorkspace();
  const thread = (s.activeThreadId ? s.threads[s.activeThreadId] : null) ?? null;
  const pane = (() => {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    return tab?.activePaneId ? s.panes[tab.activePaneId] : undefined;
  })();
  const meta = thread?.info?.metadata;
  // Derived here for the same reason every other surface derives it, and it matters
  // most here: the rail is on screen from every surface, so a state written down in
  // this component would be the one a user goes on reading longest after it stopped
  // being true.
  const status = thread ? threadStatus(thread, s.pendingApprovals) : null;
  // What the broadcast covers, named rather than left as "somewhere": the rail is on
  // screen from every surface, including the ones that are not showing the panes.
  const broadcastTab = (() => {
    if (!s.broadcast) return null;
    const tab = s.tabs.find((t) => t.id === s.broadcast!.tabId);
    return tab ? tabDisplayTitle(tab, s.panes) : null;
  })();

  // How the workspace's agents stand, in one phrase, from the two derivations the Deck
  // and the top bar already read. Halves that are zero are dropped rather than printed:
  // "0 waiting" is a sentence about nothing, and the phrase disappears entirely when
  // there is no agent to describe.
  const running = activeThreadCount(s);
  const waiting = threadsNeedingUser(s).length;
  // Decisions, which is a different number from agents-waiting and is not derivable from
  // it. A Thread holding three requests is one agent and three questions, and a request
  // with no Thread at all — a command you typed that a rule held, a trigger's command —
  // belonged to neither count until this one existed. Both are printed because both are
  // true and neither implies the other; the rail said "1 waiting" over five unanswered
  // decisions before this line was here.
  const decisions = pendingDecisions(s).length;
  const agents = [
    running > 0 ? `${running} running` : null,
    waiting > 0 ? `${waiting} waiting` : null,
    // Only when it says something the count beside it does not. One agent with one
    // question is one fact told twice, and a rail is one line.
    decisions > 0 && decisions !== waiting ? t("app.rail.decisions", { n: decisions }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Background work in flight, in the same shape as the phrase above: absent entirely
  // when there is none, rather than a slot that says "0 tasks".
  //
  // One task is named, because a name is what makes the slot worth a glance — "Index
  // /Users/dev/proj" answers what is happening, where "1 task" only says that something
  // is. Several are counted instead and the tooltip lists them: the rail is one line,
  // and two long titles in it would push the agent counts off the end.
  //
  // No number beside it for either producer Tervin has, and that is the honest state of
  // the "task progress" field spec 16.5 asks for rather than an omission: neither the
  // walk nor the prune can be asked partway through, so both count once, at the end. A
  // task that *does* report a count while running says it here — `subagent.progress`
  // has the same shape and a future producer may fill it — and one that reports nothing
  // gets no bar and no spinner, because there is no measurement to draw one from.
  const tasks = runningTasks(s);
  const taskPhrase = (() => {
    if (tasks.length === 0) return null;
    if (tasks.length > 1) return `${tasks.length} background tasks`;
    const only = tasks[0]!;
    if (!only.progress) return only.title;
    return `${only.title} · ${only.progress.done.toLocaleString()} ${only.progress.unit}`;
  })();

  // The mode the *running* session reports, resolved through the modes that session
  // listed — the same expression `ModePicker` uses, so the rail cannot disagree with
  // the control. Deliberately not `s.activeMode`, which is what the *next* Thread will
  // start in: that is a setting rather than an observation, and a rail slot has no room
  // to say which of the two it means. Lowercase because it is a word in a line of text,
  // not a label; the runtime's own id shows through unchanged where the session named a
  // mode it did not list, so the rail never quietly renames a mode.
  const modeId = meta?.permission_mode ?? thread?.permissions?.mode ?? "";
  const mode = meta?.modes?.find((m) => m.id === modeId);

  // What the session has actually reported spending. Null for every runtime that has
  // reported nothing, which is most of them for most of a session.
  const cost = railCost(thread);

  // A remote pane's session, in the two states that are facts about it: Tervin has a
  // spawn in flight, or the far side is gone. Neither is a connection state — there is
  // no reconnecting to an SSH session — and the words are `ConnectionStrip`'s, which
  // owns the Reconnect button this slot deliberately does not duplicate.
  const connection = pane?.connecting ? "connecting" : pane?.exited ? "disconnected" : null;

  // Where the focused pane is, and what that directory is to the project every other
  // surface in the window is naming.
  const directory = railDirectory(
    pane?.cwd ?? null,
    s.environment?.project_root ?? null,
    pane?.remote === true,
  );
  // Joined rather than concatenated, and the same shape as `agents` above: a half with
  // nothing behind it is dropped, and the slot disappears when both are.
  // `Shell::from_env` returns `None` for an unset `$SHELL` or anything outside
  // zsh/bash/fish/pwsh/nu, so a user on ksh read "shell · tervin/ui/src" — a generic noun
  // standing exactly where a shell's name goes, which is the rail claiming to have read
  // something it did not. And `railDirectory` answers `""` until the first environment
  // arrives, which left a dangling middot at first paint.
  const shellSlot = [s.environment?.shell, directory.text].filter(Boolean).join(" · ");

  return (
    <footer
      // `.zone-rail` is the fill and the rule along the top edge — the only zone with a
      // fill of its own, which is what makes it read as a floor. It is the half of the
      // asymmetry `.zone-bar` is the other half of, and both are in base.css together
      // so neither can be made to match the other without the argument being read.
      className="row zone-rail"
      // The other half of the pair `zone-topbar` is one of, and there for the same
      // reason: the visual harness crops this band and compares two frames of it.
      data-testid="zone-rail"
      // The third landmark, named for what it says rather than for where it sits. Not a
      // live region: every slot in this line changes on its own schedule — a task's
      // elapsed seconds, a token count, a branch — and a rail that announced each one
      // would talk over everything else in the workspace. What is worth announcing from
      // here is the waiting count, and the bar above says that once.
      aria-label={t("app.rail.label")}
      style={{
        height: "var(--statusrail-h)",
        flex: "none",
        padding: "0 var(--dc-5)",
        gap: "var(--sp-4)",
        fontSize: "var(--text-meta)",
        color: "var(--tervin-muted)",
        // One line at every width the window config permits, which this rail was not.
        // A bare `<span>` in a flex row shrinks to its longest *word* and then wraps,
        // and this box has a fixed 26px height — so at 720 a workspace with one agent
        // running measured 710px of slots into 694px of rail and the overflow was
        // painted above and below the footer, over the terminal. Every slot is
        // `.truncate` now, which is what makes the shrink an ellipsis rather than a
        // second line, and every slot carries its whole value in a `title`. Every
        // control here is `.btn`, which is `flex: 0 0 auto`: text gives way and the
        // buttons do not. `overflow` is the guarantee rather than the mechanism — with
        // the slots truncating there is nothing left to clip, and a slot added later
        // without `.truncate` is contained instead of drawn over the well.
        overflow: "hidden",
        whiteSpace: "nowrap",
      }}
    >
      <SurfaceDock />

      {/* The `title` is the whole path, not the shortened one, and never nothing:
          `shortenPath` elides the middle and `.truncate` elides the end, so this slot is
          the one place the directory can be read in full. A pane with no directory of its
          own falls back to the project root, which is what the slot is already drawing —
          and where there is neither, the slot is absent rather than drawn empty, which is
          the rail's rule for every field beside it.

          Still the pane's own directory rather than the root the rest of the window
          names, and that is now a decision rather than an inheritance. The root follows
          the focused pane and resolves to the enclosing repository, so `cd src/` moves
          this slot and deliberately moves nothing else: a pane *below* its project root
          is where most of the work happens. What that costs is a line that reads as a
          disagreement with the tag in zone 1, and `railDirectory` is where it is made to
          read as the relationship it is instead. No colour and no chip for it — a normal
          state drawn as a warning is a warning that stops being read. */}
      {shellSlot !== "" && (
        <span className="truncate" data-testid="rail-shell" title={directory.title}>
          {shellSlot}
        </span>
      )}

      {/* Only for a pane that reaches off this machine, and then it is the connection's
          own name — `title` is what the pane was opened as, which for an SSH session is
          the host. A local pane says nothing here: the shell and the directory beside
          this are already this machine's, and a word that is "local" in every window
          Tervin will ever draw carries nothing. Amber only for a session that has ended,
          matching the strip in the pane; a spawn in flight is not a fault. */}
      {pane?.remote && (
        <span
          className={`truncate${connection === "disconnected" ? " tone-amber" : ""}`}
          data-testid="rail-host"
          title={
            connection === "disconnected"
              ? t("app.remote.ended")
              : connection === "connecting"
                ? t("app.remote.pending")
                : t("app.remote.other")
          }
        >
          {pane.title}
          {connection && ` · ${connection}`}
        </span>
      )}

      {/* Said only where the pane has a reason to give: a shell Tervin launched and
          could not inject into, a pane opened to run something that is not a shell, or
          a prompt that has gone somewhere the hook does not reach. A pane with a hook
          and no commands yet says nothing here — "no Blocks" about a shell that has
          never been asked to produce one is a claim with nothing behind it — and the
          entry is withdrawn the moment a Block actually forms.

          Two words, with the whole sentence in the tooltip and, for the cases that
          deserve a louder channel, on the notice rail in full. Same shape as
          `IntegrationChip` in the Connections panel: the rail is one line, and the
          sentence names a command that can be a hundred characters long. */}
      {pane?.noBlocksReason && (
        <span
          className="truncate tone-amber"
          data-testid="rail-no-blocks"
          title={pane.noBlocksReason}
        >
          no Blocks
        </span>
      )}

      {/* The route out of the pane, and back into it. See the component. */}
      <RailThreadLink />

      {/* One word, and only while the mode is on. The rail is the workspace's line, not a
          pane's, so it says that broadcast exists somewhere and the tooltip says where —
          the count and the reachability belong to the marks in the panes themselves,
          which are the thing you are looking at when you type. Amber for the reason
          "no Blocks" is: it is not an error, it is a state worth noticing. */}
      {s.broadcast && (
        <span
          className="truncate tone-amber"
          data-testid="rail-broadcast"
          title={`Keystrokes in the ${s.broadcast.paneIds.length} panes of ${
            broadcastTab ? `“${broadcastTab}”` : "that tab"
          } go to all of them. Panes in other tabs are unaffected.`}
        >
          broadcast
        </span>
      )}

      {/* The held first half of a two-chord sequence. On the rail for the reason
          scrollback's pending `g` is on the pane strip: the keystroke was consumed and
          visibly did nothing, so the wait has to be on screen or the next key means
          something else for no reason anyone can see. Amber like broadcast — a state
          worth noticing, not an error. */}
      {s.pendingKeyPrefix && (
        <span
          className="truncate tone-amber"
          data-testid="rail-key-prefix"
          title={`${formatChord(s.pendingKeyPrefix)} starts a two-chord sequence. The next chord completes it; Escape cancels. Any other key goes to the pane.`}
        >
          {formatChord(s.pendingKeyPrefix)} pending
        </span>
      )}

      {/* The branch and how it stands against its upstream. The dirty count the spec
          asks for is in the identity button in zone 1, where it has been since 11.4,
          and a second copy of it 700 pixels below would be the duplication this spec
          exists to remove. What is here is what the identity does not say: whether this
          branch is ahead or behind, and whether a rebase or a merge is mid-flight.

          **That was the intent and not the behaviour**, because the slot was drawn
          whenever there was a status at all — so on the ordinary branch, clean and level
          with its upstream, the rail spent a permanent slot on the branch name that zone 1
          was already showing. The same name in both bands, at once, in every surface. The
          division is kept by drawing the slot only when it has something the identity
          cannot carry: an upstream it is not level with, an operation caught mid-flight,
          or a focused pane that has walked out of the project, which is exactly when zone 1
          goes quiet and this becomes the only place the branch is named.

          The branch stays in the slot's own text when it is drawn, and is not reduced to a
          bare `↑2`: `main ↑2` is one readable fact and the arrows on their own are a
          convention with nothing beside them to attach to. Two renderings of one fact is
          what is being removed, and this is not one — when the rail has news, saying which
          branch the news is about is the news. */}
      {s.gitStatus && railGitHasNews(s.gitStatus, focusedPaneIsInProject(s)) && (
        <span
          className="truncate tabular"
          data-testid="rail-git"
          title={gitRailTitle(s.gitStatus)}
        >
          {s.gitStatus.branch ?? "detached"}
          {s.gitStatus.ahead > 0 && ` ↑${s.gitStatus.ahead}`}
          {s.gitStatus.behind > 0 && ` ↓${s.gitStatus.behind}`}
          {s.gitStatus.operation_in_progress && ` · ${s.gitStatus.operation_in_progress}`}
        </span>
      )}

      <div className="grow" />

      {/* Every agent in the workspace in one phrase, not just the one on screen: the
          Deck is a surface away, and an agent that stopped to ask something in a Thread
          nobody is looking at is exactly the one worth counting. */}
      {agents && (
        <span
          className="truncate tabular"
          data-testid="rail-agents"
          // The surface by name rather than by chord: a chord written into a sentence
          // keeps its shape after the binding moves, and this one is not read from the
          // keymap.
          title={t("app.rail.agents")}
        >
          {agents}
        </span>
      )}

      {/* Spec 15.5's "task progress" slot, next to the agents phrase and built the same
          way. Truncated rather than wrapped, with the full title in the tooltip: the
          rail is one line and an index task names an absolute path. */}
      {taskPhrase && (
        <span
          // `tabular` because the number in this phrase is the one number in the rail
          // that counts upward while somebody is reading it: an index walk redraws
          // `812 files` a few times a second, and proportional figures make the whole
          // slot twitch sideways on every tick. The other counters here already had it.
          className="truncate tabular"
          data-testid="rail-tasks"
          title={[
            ...tasks.map((task) => task.title),
            t("app.rail.tasks"),
          ].join("\n")}
        >
          {taskPhrase}
        </span>
      )}

      {/* Spec 19.4's `{{levelLabel}} mode`, and the only place outside Settings that
          says which level is in force. Drawn for all three rather than only for the two
          that are not the default, which is the opposite of how every other slot in this
          line behaves — and deliberately. The other slots describe something that is
          happening; this one describes how much Tervin is saying about what happens, and
          the person who needs it is the one who chose Expert weeks ago and is now
          wondering where the explanations went. A slot that appears only in the states
          they are trying to leave would be absent exactly when it is looked for.

          No tone: a disclosure level is a preference the user set, not a state worth
          noticing. Capitalised, unlike the mode beside it, because it is a name rather
          than a word in a sentence — "Guided" is what Settings calls it and what
          onboarding asked about, and the rail must use the same word or it is a second
          vocabulary for one setting. */}
      <span
        className="truncate"
        data-testid="rail-disclosure"
        title={disclosureRailTitle(s.disclosure)}
      >
        {disclosureRailLabel(s.disclosure)}
      </span>

      {mode ? (
        // The description where the session gave one, and the mode's own name where it
        // did not: a runtime may list a mode with no description at all, and a truncated
        // word with no tooltip is a state nobody can read.
        <span className="truncate" data-testid="rail-mode" title={mode.description ?? mode.name}>
          {mode.name.toLowerCase()}
        </span>
      ) : (
        modeId && (
          <span
            className="truncate"
            data-testid="rail-mode"
            title={t("app.rail.mode")}
          >
            {modeId}
          </span>
        )
      )}

      {meta?.model && (
        <span
          className="truncate tabular"
          data-testid="rail-model"
          // The one slot whose whole value is a name nobody here chooses: a runtime
          // reports whatever string it reports. Truncating it without a tooltip would
          // leave `claude-sonnet-4-5` readable as `claude-sonn…` and nowhere else.
          title={`The model this session reports using: ${meta.model}`}
        >
          {meta.model}
        </span>
      )}

      {status && (
        <span
          className={`truncate tone-${status.tone}`}
          data-testid="rail-thread-state"
          // The note where there is one, and the phrase itself where there is not.
          // `waiting for approval · observed` is the longest thing this line says, so it
          // is the slot the ellipsis reaches first, and `threadStatus` writes a note for
          // some states and not others — leaving the rest with no tooltip would make the
          // most consequential word in the rail the one with nowhere to read it whole.
          title={
            status.note ??
            `${status.label}${!status.enforceable ? " · observed" : ""}`
          }
        >
          {status.label}
          {!status.enforceable && " · observed"}
        </span>
      )}

      {/* Tokens, money, or whichever of the two the runtime reported. Absent for a
          runtime that has priced nothing — which is not the same as free, and is why
          there is no `$0.00` anywhere in this component. */}
      {cost && (
        <span
          className="truncate tabular"
          data-testid="rail-cost"
          // The breakdown where the runtime gave one, and the figures themselves where
          // it gave only a total. `12.4k tok · $0.42` is the first thing the rail cuts
          // after the Thread's state, and `formatTokens` has already rounded, so without
          // this there was nowhere to read what was actually reported.
          title={
            cost.breakdown.length > 0
              ? `Reported by this session:\n${cost.breakdown.join("\n")}`
              : [
                  cost.tokens !== null ? `${cost.tokens.toLocaleString()} tokens` : null,
                  cost.usd !== null ? formatUsd(cost.usd) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
          }
        >
          {[
            cost.tokens !== null ? `${formatTokens(cost.tokens)} tok` : null,
            cost.usd !== null ? formatUsd(cost.usd) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}

      <RailInspectorToggle />
    </footer>
  );
}

/**
 * The terminal half of the route between a pane and the Thread driving it.
 *
 * Both directions of that route existed as ideas and neither worked. `Pane.threadId` was
 * declared from the beginning and written by nothing, so a pane running an agent knew it
 * only in the sense that the agent's output was on its screen — "which agent is this" was
 * a question you answered by reading scrollback. And the one control pointing the other
 * way, `ObservedNotice`'s **Show the pane**, looked its pane up by the id the *host*
 * generated in a tree keyed by the ids this window generated: it matched nothing and so
 * drew nothing, which is a route that silently was not there.
 *
 * This is the pane's end of it, in the rail beside the other facts about the focused pane
 * — its shell, its host, whether its commands become Blocks. A button rather than a word
 * because it is the one thing in that group you can act on.
 *
 * **The way back replaces it rather than joining it.** After crossing from a Thread you
 * are standing on that Thread's own pane, so an `Open the Thread` beside a `Back to …`
 * would be two controls with one destination, and only one of them says where you came
 * from. The rail draws the way back only on the terminal surface; `ThreadPanel` draws it
 * on the other side. A jump lands on exactly one of the two, so exactly one is ever
 * shown.
 */
function RailThreadLink() {
  const s = useWorkspace();
  const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId ?? null;
  const thread = (() => {
    const id = paneId ? s.panes[paneId]?.threadId : null;
    // The store's own record, not the pane's pointer alone: `forgetThread` can take the
    // row away while the pane goes on running, and a control offering a timeline that no
    // longer exists is worse than no control.
    return id ? (s.threads[id] ?? null) : null;
  })();

  if (s.surface === "terminal" && s.returnPlace) {
    return (
      <button
        className="btn btn-xs"
        data-testid="rail-return"
        style={{ flex: "none" }}
        onClick={() => s.returnFromReveal()}
        // "the surface, the Thread and the pane you came from" rather than "that were
        // in front of you before you came here": the three things restored are the claim,
        // and the clause after them was saying "before" twice.
        title={t("app.rail.back")}
      >
        {s.returnPlace.label}
      </button>
    );
  }

  // Terminal only, unlike the pane facts beside it. Those are text and are true from
  // wherever they are read; this is an offer to go somewhere, and offering it from the
  // surface it leads to — where that Thread may already be open — is a control that
  // arrives having done nothing.
  if (s.surface !== "terminal" || !paneId || !thread) return null;

  return (
    <button
      className="btn btn-xs"
      data-testid="rail-open-thread"
      style={{ flex: "none" }}
      onClick={() => s.revealPaneThread(paneId)}
      // Names what the Thread is before offering it, because "Thread" is the product's
      // word and the reader in a terminal pane is looking at the agent, not at Tervin's
      // record of it. No claim about control: an agent started in a pane is one Tervin
      // watches, and the panel it opens says so where there is room to.
      title={`${thread.runtimeId} is running in this pane. This opens Tervin's record of it, “${thread.title}”.`}
    >
      Open the Thread
    </button>
  );
}

/**
 * The rail's permanent button, and zone 4's only on-screen affordance.
 *
 * Everything else in this line is text, on purpose — `RailThreadLink` above is the one
 * other control, and it is drawn only for a pane that has somewhere to go. Zone 4 is the surface spec 15 exists
 * to add and it shipped reachable by `⌘B` and by one row of the palette — a chord a
 * first-run user has not been told, and a list they have to know to open. On Terminal,
 * Plan, Review and History there was nothing to press.
 *
 * **Labelled with what pressing it does, never with the state it is in.** A control
 * reading `inspector` beside an inspector that is already open reads as a label for the
 * column rather than as a way to close it; `ReviewPanel`'s view switch settled the same
 * question the same way. `aria-pressed` carries the state for anything that cannot see
 * the column itself.
 *
 * **It says why before it is pressed, not only after.** `toggleInspector` refuses on the
 * Agents surface and below the width threshold, and pushes the sentence to the notice
 * rail; the same sentence is this button's tooltip in those two states, from the same
 * two constants. A control that changes its label and does nothing is the defect 15.4
 * names, and the reason has to be readable before someone spends a click finding out.
 * Left enabled rather than disabled in those states, because the store is what explains,
 * and a disabled control explains nothing to the person who wanted to know why.
 */
function RailInspectorToggle() {
  const s = useWorkspace();
  const keymap = useKeymap();
  const visible = inspectorVisible(s);
  const refusal =
    s.surface === "agents"
      ? NO_INSPECTOR_ON_AGENTS
      : s.inspectorForceClosed
        ? TOO_NARROW_FOR_INSPECTOR
        : null;

  // Whether this control has been pressed while it could not act.
  //
  // The reason was already reachable two ways and neither is the moment it is wanted.
  // The `title` needs a hover — a pointer resting on a control the reader has already
  // decided to press — and `toggleInspector` pushes a notice, which is a dismissable
  // row on the rail that a busy session may have scrolled or that the reader may
  // already have cleared. Finding #11 is what that adds up to from outside: "show
  // inspector bottom right does nothing".
  //
  // So the reason also lands beside the control, on the press, and stays while the
  // refusal holds. Not shown before the press: a sentence under an ordinary-looking
  // button on every surface that has no inspector is furniture, and the control is
  // correct to be pressable — it is `⌘B`'s own affordance and the store is what
  // explains.
  const [askedAndRefused, setAskedAndRefused] = useState(false);
  // The condition can end without another press — the window widens, or the reader
  // leaves the Agents surface — and a sentence outliving its reason is the defect one
  // level along.
  useEffect(() => {
    if (!refusal) setAskedAndRefused(false);
  }, [refusal]);

  return (
    <>
      <button
        className="btn btn-xs"
        data-testid="rail-inspector"
        aria-pressed={visible}
        title={refusal ?? withChord(keymap, "The context inspector", "inspector.toggle")}
        // Announced to a screen reader as the control's own description, so the reason
        // arrives with the control rather than as a row somewhere else on the page.
        aria-describedby={askedAndRefused ? "rail-inspector-refusal" : undefined}
        onClick={() => {
          if (refusal) setAskedAndRefused(true);
          s.toggleInspector();
        }}
      >
        {visible ? "hide inspector" : "show inspector"}
      </button>
      {askedAndRefused && refusal && (
        <span
          id="rail-inspector-refusal"
          className="meta selectable"
          data-testid="rail-inspector-refusal"
          // `role="status"` rather than `alert`: this is the answer to something the
          // reader just did, not an interruption.
          role="status"
        >
          {refusal}
        </span>
      )}
    </>
  );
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
function ClipboardRequestRow({ request }: { request: ClipboardRequest }) {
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

/**
 * Most of the window the notice rail may take before it scrolls instead of growing.
 *
 * The rail is above zone 2 and `flex: none`, so every row it gains comes out of the only
 * region that shrinks — the terminal. Unbounded, a handful of unanswered questions and a
 * few notices squeezes the pane the user is working in towards nothing, and the notices
 * that caused it are the ones nobody has read yet.
 *
 * A quarter of the window: enough for about six rows at the rail's own line height, which
 * is more than Tervin raises at once outside a genuine pile-up, and a bound low enough
 * that the terminal is always the larger half of what is on screen. Past it the rail
 * scrolls.
 */
const NOTICE_RAIL_MAX_HEIGHT = "25vh";

export function Notices() {
  const s = useWorkspace();
  const empty = s.notices.length === 0 && s.clipboardRequests.length === 0;
  return (
    <div
      data-testid="notice-rail"
      // `log` rather than `status`: this rail is appended to, and `status` carries
      // `aria-atomic: true`, which would re-read every notice on screen each time one
      // more arrived. `log` announces the addition. Polite in both cases — a notice is
      // Tervin saying what it did, and the rows that ask something are questions the
      // program behind them is already waiting on, not alarms.
      //
      // The rail is the live region rather than each row, and it is mounted whether or
      // not it has a row in it — see the call site: a region has to be watched before
      // the sentence arrives for the sentence to be a change rather than a new node.
      role="log"
      aria-live="polite"
      aria-label="Notices"
      style={{
        flex: "none",
        // No hairline across the window while there is nothing above it. The rail has no
        // height when it is empty, and a border is the one thing that would still draw.
        borderBottom: empty ? undefined : "1px solid var(--tervin-line)",
        maxHeight: NOTICE_RAIL_MAX_HEIGHT,
        overflowY: "auto",
      }}
    >
      {/* Above the notices, because these are the only rows that ask something. A
          question sitting under three dismissible sentences is a question that gets
          missed, and an unanswered clipboard request is a program still waiting. */}
      {s.clipboardRequests.map((request) => (
        <ClipboardRequestRow key={request.id} request={request} />
      ))}
      {s.notices.map((notice, i) => (
        <NoticeRow key={notice} notice={notice} index={i} />
      ))}
    </div>
  );
}

/**
 * A reading speed, in words per minute.
 *
 * 200 is the usual figure for prose on a screen and is deliberately on the slow side of
 * the range quoted for it, because a notice is read cold: nobody is expecting the
 * sentence and it is often about something that just went wrong.
 */
const NOTICE_WORDS_PER_MINUTE = 200;

/**
 * The least time any notice stays, however short it is.
 *
 * "Copied." is two words and would otherwise be given about half a second, which reads
 * as a flicker rather than as an answer. Five seconds is long enough to notice something
 * appeared, look at it, and finish it.
 */
const NOTICE_MIN_DWELL_MS = 5_000;

/** How long this sentence is worth, at the speed above and never under the floor. */
function dwellFor(text: string): number {
  const words = text.trim().split(/\s+/).length;
  return Math.max(NOTICE_MIN_DWELL_MS, Math.round((words / NOTICE_WORDS_PER_MINUTE) * 60_000));
}

/**
 * One notice, which takes itself away once it has been on screen long enough to read.
 *
 * **`clearNotice` and not `dismissNotice`, and the difference is the whole care in this
 * component.** A dismissal is the user saying they have read a sentence, and the store
 * remembers it in `dismissedNotices` so the backend does not raise it again. A timeout is
 * not that. Nobody has said anything, so nothing is remembered and the same sentence may
 * be raised again the moment it is true again. Using the wrong one here would mean a
 * notice that expired unread could never be shown to that user a second time.
 *
 * Two things stop the sentence disappearing unread, and both are the same worry:
 *
 * - **The pointer.** Hovering restarts the clock, so a notice being read is not taken
 *   away mid-sentence, and one being read slowly is never taken away at all.
 * - **A window nobody is looking at.** The clock does not run while the document is
 *   hidden, and starts over when it comes back. A notice raised while you were in another
 *   application is the one most worth keeping, and a timer that ran in the background
 *   would be certain to have eaten exactly that one.
 *
 * The dwell is derived from the sentence rather than fixed, because these are sentences
 * and not toasts: the rail carries everything from "Copied." to a two-line account of why
 * a path was refused, and one number cannot be right for both.
 *
 * Dismiss stays. It is the control that says the user has read this, and it is the only
 * route that records that.
 */
function NoticeRow({ notice, index }: { notice: string; index: number }) {
  const [reading, setReading] = useState(false);

  useEffect(() => {
    if (reading) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      timer = setTimeout(() => useWorkspace.getState().clearNotice(notice), dwellFor(notice));
    };
    const again = () => {
      clearTimeout(timer);
      start();
    };
    start();
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", again);
    };
    // `reading` is a dependency on purpose: leaving the pointer restarts the clock from
    // the top rather than resuming a remainder nobody can see.
  }, [notice, reading]);

  return (
    <div
      data-testid="notice"
      className="row"
      // Focus as well as hover, so the clock also stops for a reader moving through the
      // rail with the keyboard, who has no pointer to hold still.
      onMouseEnter={() => setReading(true)}
      onMouseLeave={() => setReading(false)}
      onFocusCapture={() => setReading(true)}
      onBlurCapture={() => setReading(false)}
      style={{
        padding: "var(--sp-2) var(--sp-6)",
        background: "var(--tervin-block-hover)",
        fontSize: "var(--text-meta)",
      }}
    >
      <span className="dot dot-amber" aria-hidden="true" />
      <span className="grow selectable" style={{ textWrap: "pretty" }}>
        {notice}
      </span>
      <button
        className="btn btn-xs btn-ghost"
        data-testid="notice-dismiss"
        onClick={() => useWorkspace.getState().dismissNotice(index)}
      >
        Dismiss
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
 * session, a tmux attach, a serial device or a Tier 3 agent pane, and a duplicate that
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
    // `writeToPane` — the same single door every picker submits through. Nothing here
    // appends a carriage return; a binding that submits is one whose author wrote the
    // \r themselves, consent given in the binding, and `steprunner.ts` stays the only
    // thing in ui/src that adds one.
    case "terminal.sendText": {
      const reading = parseSendText(arg ?? "");
      if ("refusal" in reading) {
        // The composer refuses this before it is stored, but a stored row can be
        // edited by hand — and a chord that consumed a keystroke over an unreadable
        // argument in silence would be the control DESIGN.md rejects by name.
        if (!performable) s.pushNotice(reading.refusal);
        return "held";
      }
      if (!pane || !writeToPane(pane, reading.text)) {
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

    case "palette.open":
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
      // Answered before anything is closed. `s` is the snapshot `runAction` took and
      // zustand replaces the state object rather than mutating it, so the setters below
      // would leave it saying the truth anyway — but a decision that depends on reading
      // a stale object fifteen lines later is one the next edit gets wrong.
      const onlyFirstRun = !overlayOpen({ ...s, onboardingOpen: false });

      s.setPalette(false);
      s.setSearch(false);
      // Universal search, and this is the only place it can be answered: this handler
      // runs on `window` in capture and consumes the key, so an Escape branch inside the
      // overlay's own query field would never be reached.
      s.setUniversalSearch(false);
      s.setSettings(false);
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
      // The Unicode picker, for exactly the reason paste history is here.
      s.setUnicodePicker(false);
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
      // First run, and this is the only place it can be answered from the keyboard —
      // this handler runs on `window` in capture, so an Escape branch inside the flow
      // would never be reached. Escape here *is* an answer, unlike the remote-install
      // question below: the flow is skippable by design and its own control says the
      // same thing, so leaving is recorded and it does not open again.
      //
      // Only when first run is the thing on screen, though, and that is not the same
      // question as "is first run up". `Keymap.resolve` falls back to the `global`
      // bindings from the `overlay` context, so every chord still fires while the flow
      // is drawn: ⌘P puts the palette over it, ⌘, and ⌘J mount *behind* its scrim and
      // hold the keyboard where nobody can see them. Without this guard the Escape that
      // dismisses one of those spends the profile's one first run, and the only way back
      // in is a button in Settings the user has not reached yet. Asked through
      // `overlayOpen` with the flow itself taken out, so an overlay added later is
      // covered without anybody remembering this line.
      if (onlyFirstRun) s.dismissOnboarding();
      // Escape is the cancel. Left out, the close question would keep `overlayOpen`
      // true — the terminal has given up the keyboard, so the one key that reliably
      // dismisses a dialog would be consumed here and do nothing.
      s.setPendingClose(null);
      // The same for the remote-install question, and Escape is "not now" rather than
      // "never": a key pressed to get a sheet off the screen is not an answer about a
      // machine, and recording one would be putting words in someone's mouth.
      s.answerRemoteIntegration("later", null);
      return "done";
    }

    case "settings.open":
      s.setSettings(true);
      return "done";

    case "surface.terminal":
      s.setSurface("terminal");
      return "done";
    case "surface.plan":
      s.setSurface("plan");
      return "done";
    case "surface.agents":
      s.setSurface("agents");
      return "done";
    case "surface.review":
      s.setSurface("review");
      return "done";
    case "surface.debug":
      s.setSurface("debug");
      return "done";
    case "surface.ledger":
      s.setSurface("ledger");
      return "done";
    case "surface.history":
      s.setSurface("history");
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
    // Opened with or without a pane, and the accept path is what says when there is
    // nowhere to type: the picker is also for *reading* what a character is called,
    // and a chord that silently did nothing with no pane focused would be the silent
    // disabled control `docs/DESIGN.md` rejects.
    case "unicode.picker":
      s.setUnicodePicker(true);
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
      // Previously switched surface, which quietly meant the Connections panel — SSH
      // hosts, tmux sessions, serial ports — was written and never reachable.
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
function railDirectory(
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
