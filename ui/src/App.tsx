/**
 * The workspace shell.
 *
 * Structured as **surfaces**, not as a permanent multi-column layout: the top bar
 * switches between Terminal, Plan, Agents and Review, and exactly one is on screen
 * at a time. Each surface then uses at most two columns internally.
 *
 * That is the design system's central layout rule — two columns maximum, a third
 * pane means something collapses — and it is a real constraint rather than a
 * stylistic one. A rail plus a terminal plus an inspector is three columns, which
 * on a laptop leaves the terminal too narrow to be the thing you work in.
 *
 * Geometry here is not approximate: top bar 42, tab strip 29, status rail 25,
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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./lib/api";
import { open } from "@tauri-apps/plugin-dialog";
import {
  activeThemeId,
  activeThreadCount,
  defaultPaneFields,
  describeError,
  describeHost,
  keyContextFor,
  profileAppearance,
  runningInPanes,
  tabDisplayTitle,
  threadsAwaitingPlan,
  threadsNeedingUser,
  useKeymap,
  useWorkspace,
  type ClipboardRequest,
  type Pane,
  type Surface,
  type TabClose,
} from "./lib/store";
import { applyTheme, findTheme } from "./design/themes";
import { listPanes, serialise as serialisePaneTree } from "./lib/panes";
import {
  ACTION_STATUS,
  formatChord,
  keymapFor,
  type KeyContext,
  type Keymap,
} from "./lib/keymap";
import {
  clearPane,
  currentLine,
  goToBlock,
  paneObservability,
  scrollbackKey,
  selectAllInPane,
  serialisePane,
  toggleScrollback,
} from "./components/TerminalPane";
import { PaneTree } from "./components/PaneTree";
import { SearchOverlay } from "./components/SearchOverlay";
import { Mark } from "./components/Mark";
import { ThreadPanel } from "./components/ThreadPanel";
import { ReviewPanel } from "./components/ReviewPanel";
import { ApprovalSheet } from "./components/ApprovalSheet";
import { CommandPalette } from "./components/CommandPalette";
import { KeyReference } from "./components/KeyReference";
import { SettingsPanel } from "./components/SettingsPanel";
import { AgentDeck } from "./components/AgentDeck";
// The tab strip's finished marker and a Block's own row have to agree about what
// "failed" looks like, so they read the status through the same function.
import { toneForStatus } from "./components/BlocksPanel";
import { PlanSurface } from "./components/PlanSurface";
import { HistorySurface } from "./components/HistorySurface";
import { FileExplorer } from "./components/FileExplorer";
import { ConnectionsPanel } from "./components/ConnectionsPanel";
import { SavedCommands } from "./components/SavedCommands";
import { CommandHistory } from "./components/CommandHistory";
import { PasteHistory } from "./components/PasteHistory";
import { DirectoryJump } from "./components/DirectoryJump";
import { CompletionMenu } from "./components/CompletionMenu";
import { GitPanel } from "./components/GitPanel";

/** The surfaces, in the order the switcher shows them. */
const SURFACES: { id: Surface; label: string }[] = [
  { id: "terminal", label: "Terminal" },
  { id: "plan", label: "Plan" },
  { id: "agents", label: "Agents" },
  { id: "review", label: "Review" },
  // Last because it is the one you go to deliberately rather than watch.
  { id: "history", label: "History" },
];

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
  // The *effective* theme, which is not always the one in the picker: with sync on it
  // is whichever half of the light/dark pair the observed system calls for.
  //
  // `customThemes` is the third input and the one that is easy to leave out. An id is
  // resolved against a registry the theme editor replaces, so saving an edit to the
  // theme already on screen changes the colours without changing the id — and an effect
  // keyed on the id alone would never re-run, leaving Save looking like it did nothing.
  // The list is replaced wholesale on every save, never mutated, so its identity is a
  // sound trigger; it moves on a save, a delete and the startup load, and at no other
  // time.
  useEffect(() => {
    applyTheme(findTheme(activeThemeId(s.appearance, s.systemAppearance)));
    const root = document.documentElement;
    root.style.setProperty("--font-mono", s.appearance.fontFamily);
    root.style.setProperty("--font-mono-size", `${s.appearance.fontSize}px`);
    root.style.setProperty("--font-mono-line-height", String(s.appearance.lineHeight));
    root.style.setProperty(
      "--mono-ligatures",
      s.appearance.ligatures ? "common-ligatures" : "none",
    );
  }, [s.appearance, s.systemAppearance, s.customThemes]);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < NARROW);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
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
        s.refreshGit(),
        s.refreshBlocks(),
        s.refreshAgents(),
        // Before any pane is made, and that order is load-bearing rather than tidy:
        // `makePane` reads the default terminal profile synchronously, so a first pane
        // opened before this landed would be a plain login shell in a workspace whose
        // default says otherwise — and nothing afterwards would correct it.
        s.refreshTerminalProfiles(),
      ]);
      // Last session first, falling back to one fresh pane. Both are idempotent in
      // the store, so a remount or a double-invoked effect cannot open a second pane.
      const restored = await s.restoreSession((saved) => ({
        ...makePane(saved.cwd || undefined),
        title: saved.title,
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
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Backend events, subscribed once; handlers read fresh state.
  useEffect(() => {
    const store = useWorkspace.getState;
    const subs = [
      api.on<api.TervinEvent>("thread://event", (event) => {
        store().appendThreadEvent(event);
        if (event.payload.type === "permission.requested") {
          void store().refreshApprovals();
        }
      }),
      api.on<{ threadId: string; state: api.ThreadState }>("thread://state", (p) =>
        store().setThreadState(p.threadId, p.state),
      ),
      // An agent someone started in a pane. Arrives before that Thread's events,
      // which are dropped for a Thread the UI has not been told about.
      api.on<api.ObservedThread>("thread://observed", (thread) => store().observeThread(thread)),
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
          [p.title, p.body].filter(Boolean).join(" — ") || "A program sent a notification.",
        );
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
    const flush = () => void useWorkspace.getState().saveSession(serialisePane);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, []);

  // Rebuilt when the user's overrides change and not otherwise. `keymapFor` caches on
  // the overrides themselves, so the palette and the reference sheet resolve against
  // this same instance; the memo is what keeps this component from serialising them on
  // every render, and `App` renders on every store change.
  const keymap = useMemo(() => keymapFor(s.keybindings), [s.keybindings]);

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

      // Copy and paste are among the chords this answers `null` for: they are the
      // platform's, and `keymap.ts` says why. There were two special cases here for
      // them, which resolved a binding and then declined to act on it — a longer way of
      // arriving where an unbound chord already arrives.
      const action = keymap.resolve(e, context);
      if (!action) return;

      // Only a handled action consumes the key. Anything else falls through to
      // the program in the pane, which is what keeps vim and emacs usable.
      if (runAction(action, pane)) {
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

  return (
    <div className="col" style={{ height: "100%", background: "var(--tervin-bg)" }}>
      <TopBar keymap={keymap} waitingCount={waiting.length} />
      {(s.notices.length > 0 || s.clipboardRequests.length > 0) && <Notices />}

      <div className="grow" style={{ display: "flex", minHeight: 0, minWidth: 0 }}>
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
        {s.surface === "agents" && <AgentsSurface narrow={narrow} />}
        {s.surface === "review" && <ReviewSurface narrow={narrow} />}
        {s.surface === "history" && <HistorySurface narrow={narrow} />}
      </div>

      {s.appearance.keyHints && <KeyHintBar keymap={keymap} />}
      <StatusRail />

      {s.paletteOpen && (
        <CommandPalette onNewPane={() => useWorkspace.getState().addPane(makePane())} />
      )}
      {s.settingsOpen && <SettingsPanel />}
      {s.connectionsOpen && <ConnectionsOverlay />}
      {s.savedCommandsOpen && <SavedCommands />}
      {s.commandHistoryOpen && <CommandHistory />}
      {s.pasteHistoryOpen && <PasteHistory />}
      {s.directoryJumpOpen && <DirectoryJump />}
      {s.completionMenu && <CompletionMenu subject={s.completionMenu} />}
      {s.referenceOpen && <KeyReference />}
      {s.pendingApprovals.length > 0 && <ApprovalSheet />}
      {s.pendingTabClose && <TabCloseDialog pending={s.pendingTabClose} />}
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
function TabCloseDialog({ pending }: { pending: TabClose }) {
  const s = useWorkspace();
  const dismiss = () => s.setPendingTabClose(null);

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm closing a tab"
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
          <span className="dot dot-amber" />
          <strong style={{ fontSize: "var(--text-subsection)" }}>
            Close “{pending.title}”?
          </strong>
        </div>

        <div style={{ padding: "var(--sp-7)", overflow: "auto" }}>
          {pending.running.length > 0 && (
            <>
              <p className="meta" style={{ margin: 0, textWrap: "pretty" }}>
                {pending.running.length === 1
                  ? "One command started in this tab and has not finished:"
                  : `${pending.running.length} commands started in this tab and have not finished:`}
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
                Whether anything is still running in this tab was not observed. A pane
                here runs a shell Tervin has no hook for, so a command in it leaves no
                record either way.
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
          <span className="meta grow">Closing the tab ends its shells.</span>
          {/* Focus starts on Cancel, as it does for a path outside the project: the
              dialog is here because closing may cost something, and the answer that
              costs it must not be one Return away. */}
          <button className="btn" onClick={dismiss} autoFocus>
            Cancel
          </button>
          <button className="btn btn-danger" onClick={() => s.closeTab(pending.tabId)}>
            Close tab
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
  const newPaneChord = useKeymap().keysFor("pane.new");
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
              is reachable from the top bar whatever its own chord is. */}
          {newPaneChord ? (
            <>
              No panes open. <kbd>{newPaneChord}</kbd> opens a shell.
            </>
          ) : (
            "No panes open. New pane has no chord; the command palette still has it."
          )}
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
            />
          </div>
        );
      })}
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
          {panes}
        </>
      ) : (
        <>
          {panes}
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
          <ExplorerColumn />
          {withTabs}
        </>
      ) : (
        <>
          {withTabs}
          <ExplorerColumn />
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
 */
function ExplorerColumn() {
  const s = useWorkspace();
  const width = Math.max(180, Math.min(s.listColumnWidth, 520));
  const onLeft = s.appearance.explorerSide === "left";

  const handle = (
    <ColumnHandle onDrag={(delta) => s.setListColumnWidth(width + (onLeft ? delta : -delta))} />
  );

  return (
    <>
      {!onLeft && handle}
      <div
        style={{
          width,
          flex: "none",
          minHeight: 0,
          display: "flex",
          borderRight: onLeft ? "1px solid var(--tervin-line)" : undefined,
          borderLeft: onLeft ? undefined : "1px solid var(--tervin-line)",
        }}
      >
        <FileExplorer />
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
      right={<ReviewPanel />}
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
      role="dialog"
      aria-modal="true"
      aria-label="Connections"
      tabIndex={-1}
      onClick={() => s.setConnections(false)}
      style={{
        position: "fixed",
        inset: 0,
        background: "color-mix(in srgb, var(--tervin-bg) 70%, transparent)",
        display: "grid",
        placeItems: "center",
        padding: "var(--sp-6)",
        zIndex: 150,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="col"
        style={{
          width: "min(760px, 96vw)",
          height: "min(600px, 88vh)",
          background: "var(--tervin-panel)",
          border: "1px solid var(--tervin-line)",
          borderRadius: "var(--radius-lg)",
          overflow: "hidden",
        }}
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

/** Agents: Threads list, then the selected Thread. Two columns. */
function AgentsSurface({ narrow }: { narrow: boolean }) {
  const s = useWorkspace();

  return (
    <TwoColumn
      narrow={narrow}
      leftWidth={s.listColumnWidth}
      onResize={s.setListColumnWidth}
      listLabel="Threads"
      left={
        <div className="col" style={{ minHeight: 0, width: "100%" }}>
          <div className="panel-header">
            <span className="label">Threads</span>
            <span className="meta truncate">Waiting first, then running, then done</span>
          </div>
          <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
            <AgentDeck />
          </div>
        </div>
      }
      right={<ThreadPanel />}
    />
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
            borderBottom: "1px solid var(--tervin-raised)",
          }}
        >
          <button className="btn btn-sm" onClick={() => setShowLeft((v) => !v)}>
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
      <ColumnHandle onDrag={(delta) => onResize(leftWidth + delta)} />
      <div className="grow" style={{ minWidth: 0, minHeight: 0, display: "flex" }}>
        {right}
      </div>
    </div>
  );
}

/**
 * A 5px vertical drag handle.
 *
 * Pointer capture is on `window` so a fast drag cannot outrun the element and
 * leave the divider stuck to the cursor.
 */
function ColumnHandle({ onDrag }: { onDrag: (delta: number) => void }) {
  const ref = useRef<HTMLDivElement | null>(null);

  return (
    <div
      ref={ref}
      className="handle-col"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize columns"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onDrag(-16);
        else if (e.key === "ArrowRight") onDrag(16);
        else return;
        e.preventDefault();
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        ref.current?.setAttribute("data-dragging", "true");
        let last = event.clientX;
        const move = (e: PointerEvent) => {
          const delta = e.clientX - last;
          last = e.clientX;
          if (delta !== 0) onDrag(delta);
        };
        const up = () => {
          ref.current?.removeAttribute("data-dragging");
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          document.body.style.cursor = "";
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        document.body.style.cursor = "col-resize";
      }}
    />
  );
}

// -------------------------------------------------------------------- chrome

function TopBar({ keymap, waitingCount }: { keymap: Keymap; waitingCount: number }) {
  const s = useWorkspace();
  // In the store rather than in this component, because ⇧⌘P opens it and `runAction`
  // has only the store to reach. The overflow menu below stays local: nothing but a
  // click opens that one.
  const profileOpen = s.profileMenuOpen;
  const setProfileOpen = s.setProfileMenu;
  const [moreOpen, setMoreOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const active = activeThreadCount(s);
  const awaitingPlan = threadsAwaitingPlan(s).length;
  const git = s.gitStatus;
  const profile = s.agents?.profiles.find((p) => p.id === s.activeProfileId);
  const changed = git?.files.filter((f) => f.stage !== "untracked").length ?? 0;
  // Null when the action has been unbound, and each cap below is drawn only when there
  // is a chord to draw: a key cap is a bordered box, and an empty one is a control that
  // says nothing while looking like it should.
  const profileChord = keymap.keysFor("agent.profile");
  const paletteChord = keymap.keysFor("palette.open");

  // Any click outside closes an open menu.
  useEffect(() => {
    if (!profileOpen && !moreOpen) return;
    const close = () => {
      setProfileOpen(false);
      setMoreOpen(false);
    };
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [profileOpen, moreOpen, setProfileOpen]);

  // Opened by ⇧⌘P, the keyboard is wherever it was — in a pane, most likely. Focusing
  // the menu is what makes Tab walk its profiles rather than the document behind it,
  // and it is why the menu is in `overlayOpen`: without that the pane would take the
  // keyboard straight back.
  useEffect(() => {
    if (profileOpen) profileMenuRef.current?.focus();
  }, [profileOpen]);

  return (
    <header
      className="row"
      data-tauri-drag-region
      style={{
        height: "var(--topbar-h)",
        flex: "none",
        // Room for the traffic lights under an overlay title bar.
        padding: "0 10px 0 84px",
        borderBottom: "1px solid var(--tervin-raised)",
        gap: "var(--sp-3)",
      }}
    >
      <Mark size={16} />

      {/* The project decides what the file index holds, what `@path` completes
          against, and where a Thread starts. It was inferred at launch and there
          was no way to change it from inside the app — so a Tervin that guessed a
          subdirectory could not find the rest of the repository and could not be
          told otherwise. The control that shows the project now also sets it. */}
      <button
        className="btn btn-sm"
        onClick={() => void chooseProject(s)}
        title={`${s.environment?.project_root ?? "Choose a project"}\nClick to open a different project.`}
        style={{ borderColor: "var(--tervin-raised)" }}
      >
        <span className="truncate" style={{ maxWidth: 170 }}>
          {shortenPath(s.environment?.project_root ?? "—")}
        </span>
      </button>

      {git && (
        <span className="chip" title={git.operation_in_progress ?? "Git"}>
          <span className={`dot ${git.dirty ? "dot-amber" : "dot-muted"}`} />
          {git.detached ? "detached" : (git.branch ?? "no branch")}
          {changed > 0 && ` · ${changed} changed`}
        </span>
      )}

      {/* Surface switcher: 26px pills, the active one filled. */}
      <div className="row" style={{ gap: 2, marginLeft: "var(--sp-2)" }}>
        {SURFACES.map((surface) => (
          <button
            key={surface.id}
            className="segment"
            aria-selected={s.surface === surface.id}
            onClick={() => s.setSurface(surface.id)}
          >
            {surface.label}
            {/* A plan is a decision the agent has stopped and is waiting on. Marked
                the same way as the other surfaces that want something, because a
                waiting plan with no badge is indistinguishable from no plan. */}
            {surface.id === "plan" && awaitingPlan > 0 && (
              <span
                className="mono tabular tone-amber"
                style={{ fontSize: "var(--text-tag)" }}
                title="A plan is waiting for your decision"
              >
                {awaitingPlan}
              </span>
            )}
            {surface.id === "agents" && active > 0 && (
              <span className="mono dim tabular" style={{ fontSize: "var(--text-tag)" }}>
                {active}
              </span>
            )}
            {surface.id === "review" && changed > 0 && (
              <span className="mono dim tabular" style={{ fontSize: "var(--text-tag)" }}>
                {changed}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="grow" />

      {waitingCount > 0 && (
        <button
          className="chip chip-amber"
          onClick={() => s.setSurface("agents")}
          title="An agent is blocked on you"
        >
          <span className="dot dot-amber" />
          {waitingCount} waiting on you
        </button>
      )}

      {/* Agent profile: how multiple accounts and installs are switched. */}
      <div style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
        <button
          className="btn btn-sm"
          data-testid="agent-profile-button"
          onClick={() => setProfileOpen(!profileOpen)}
          title={withChord(keymap, "Agent profile", "agent.profile")}
          style={{ borderColor: "var(--tervin-raised)" }}
        >
          <span className={`dot ${profile?.sensitive ? "dot-amber" : "dot-teal"}`} />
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
                borderBottom: "1px solid var(--tervin-raised)",
              }}
            >
              <span className="label grow">Agent profile</span>
              {profileChord && <kbd>{profileChord}</kbd>}
            </div>
            {(s.agents?.profiles ?? []).map((p) => (
              <button
                key={p.id}
                className="list-row"
                aria-selected={p.id === s.activeProfileId}
                onClick={() => {
                  s.setActiveProfile(p.id);
                  setProfileOpen(false);
                }}
              >
                <span className={`dot ${p.sensitive ? "dot-amber" : "dot-teal"}`} />
                <span className="col grow" style={{ gap: 2 }}>
                  <span className="truncate" style={{ fontSize: "var(--text-control)" }}>
                    {p.name}
                  </span>
                  <span className="mono meta truncate">
                    {Object.entries(p.env)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(" ") || p.binary}
                  </span>
                </span>
                {p.id === s.activeProfileId && <span className="tone-teal">✓</span>}
              </button>
            ))}
            <div className="row" style={{ padding: "var(--sp-2) var(--sp-6)" }}>
              <span className="meta grow">New Threads use this profile</span>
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

      <button className="btn btn-sm" onClick={() => s.setPalette(true)}>
        Search
        {paletteChord && <kbd>{paletteChord}</kbd>}
      </button>

      {/* Overflow, so the bar never clips its own controls. */}
      <div style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
        <button
          className="btn btn-sm btn-ghost"
          onClick={() => setMoreOpen((v) => !v)}
          title="More"
        >
          ⋯
        </button>
        {moreOpen && (
          <div
            className="overlay-surface col"
            style={{
              position: "absolute",
              top: "calc(100% + 4px)",
              right: 0,
              width: 210,
              zIndex: 200,
            }}
          >
            {(
              [
                ["Settings", () => s.setSettings(true)],
                ["Command palette", () => s.setPalette(true)],
                ["Find in terminal", () => { s.setSurface("terminal"); s.setSearch(true); }],
              ] as [string, () => void][]
            ).map(([label, run]) => (
              <button
                key={label}
                className="list-row"
                onClick={() => {
                  run();
                  setMoreOpen(false);
                }}
              >
                <span style={{ fontSize: "var(--text-control)" }}>{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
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
const TAB_DRAG_TYPE = "application/x-tervin-tab";

/**
 * Which half of a tab the pointer is over.
 *
 * The axis follows the strip rather than the screen: a left or right strip stacks its
 * tabs top to bottom, so the question there is whether the pointer is above the tab's
 * middle, not whether it is left of it. Reading the wrong axis puts the insertion line on
 * an edge the drop will not use, and it does so only in the two arrangements a hand test
 * on a top strip never reaches.
 */
function onLeadingHalf(
  clientX: number,
  clientY: number,
  box: DOMRect,
  vertical: boolean,
): boolean {
  return vertical ? clientY < box.top + box.height / 2 : clientX < box.left + box.width / 2;
}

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

/** The insertion line: 2px on the leading or trailing edge, along the strip's own axis. */
function insertionLine(before: boolean, vertical: boolean): string {
  const offset = before ? "2px" : "-2px";
  return vertical
    ? `inset 0 ${offset} 0 0 var(--tervin-accent)`
    : `inset ${offset} 0 0 0 var(--tervin-accent)`;
}

function TabStrip() {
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
  // The tab being renamed, and what has been typed into it so far. Held here rather than
  // in the store because it is not workspace state: an abandoned rename should leave no
  // trace, and nothing outside this strip can act on a half-typed name.
  const [renaming, setRenaming] = useState<{ tabId: string; value: string } | null>(null);
  // Escape has to un-commit a rename that blur is about to commit, and blur fires after
  // the state update that removes the input. A ref, because the blur handler reads it in
  // the same tick and a state write would not be visible yet.
  const abandoned = useRef(false);

  /** Take what was typed, or discard it. */
  function endRename(commit: boolean): void {
    const current = renaming;
    setRenaming(null);
    if (!current || !commit) return;
    s.renameTab(current.tabId, current.value);
  }

  if (s.tabs.length === 0) return null;

  const position = s.appearance.tabBarPosition;
  const vertical = position === "left" || position === "right";
  const active = s.tabs.find((t) => t.id === s.activeTabId);
  const zoomed = Boolean(active?.zoomedPaneId);

  /** What `+` does, which is a preference rather than a decision. */
  function addNew() {
    const store = useWorkspace.getState();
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
      className={vertical ? "col" : "row"}
      role="tablist"
      aria-orientation={vertical ? "vertical" : "horizontal"}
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
              gap: 1,
              borderRight:
                position === "left" ? "1px solid var(--tervin-raised)" : undefined,
              borderLeft:
                position === "right" ? "1px solid var(--tervin-raised)" : undefined,
            }
          : {
              height: "var(--tabstrip-h)",
              flex: "none",
              borderBottom:
                position === "top" ? "1px solid var(--tervin-raised)" : undefined,
              borderTop:
                position === "bottom" ? "1px solid var(--tervin-raised)" : undefined,
              padding: "0 var(--sp-3)",
              gap: 0,
            }
      }
    >
      {s.tabs.map((tab) => {
        const selected = tab.id === s.activeTabId;
        const panes = tab.root ? listPanes(tab.root) : [];
        const anyExited = panes.some((id) => s.panes[id]?.exited);
        const anyBell = panes.some((id) => s.panes[id]?.bell);
        const running = runningInPanes(s, panes);
        // One per tab: the marker has one slot, and with a split the first pane to report
        // is as good an answer as any — both are in the tab the user is being sent to.
        const finished = panes.map((id) => s.finishedBlocks[id]).find(Boolean);
        const shown = tabDisplayTitle(tab, s.panes);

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
                height: "var(--tabstrip-h)",
                // The same box the tab occupies, so committing or cancelling does not
                // shuffle every tab after it sideways.
                padding: vertical ? "0 var(--sp-3)" : "0 11px",
                flex: "none",
                minWidth: 0,
                borderBottom: vertical ? undefined : "1px solid transparent",
                background: "var(--tervin-block-hover)",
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
                title="Return to rename, Escape to cancel. An empty name goes back to following the pane's own title."
                onChange={(e) => setRenaming({ tabId: tab.id, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    endRename(true);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    abandoned.current = true;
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
                  background: "var(--tervin-bg)",
                  border: "1px solid var(--tervin-accent)",
                  borderRadius: 2,
                  color: "var(--tervin-ink)",
                  // The face comes from `.mono`, which carries the ligature setting
                  // too. Only the size is set here: a form control inherits neither
                  // from the strip around it.
                  fontSize: "var(--text-meta)",
                  padding: "0 3px",
                  height: "calc(var(--tabstrip-h) - 8px)",
                }}
              />
            </div>
          );
        }

        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={selected}
            onClick={() => s.setActiveTab(tab.id)}
            draggable
            onDragStart={(e) => {
              dragging.current = tab.id;
              // Written but never read back — the drop reads `dragging` above. It is
              // written because Gecko refuses to begin a drag whose payload is empty,
              // and read defensively because a synthetic drag event carries no
              // `DataTransfer` at all.
              e.dataTransfer?.setData(TAB_DRAG_TYPE, tab.id);
              if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              // A drag that did not start in this strip is not a tab move. Left alone,
              // it keeps the browser's own default, which is to refuse the drop.
              if (!dragging.current) return;
              // `dragover` defaults to rejecting the drop, so this is what makes the
              // strip a drop target at all rather than a cosmetic preventDefault.
              e.preventDefault();
              const before = onLeadingHalf(
                e.clientX,
                e.clientY,
                e.currentTarget.getBoundingClientRect(),
                vertical,
              );
              // Guarded: `dragover` fires continuously while the pointer is still, and
              // an unconditional write would rerender the whole strip per event.
              setDropAt((at) =>
                at?.tabId === tab.id && at.before === before ? at : { tabId: tab.id, before },
              );
            }}
            onDragLeave={() => setDropAt((at) => (at?.tabId === tab.id ? null : at))}
            onDrop={(e) => {
              const from = s.tabs.findIndex((t) => t.id === dragging.current);
              // The drop consumes the drag. `dragend` clears this too, and has to: a drag
              // released outside the strip never produces a drop.
              dragging.current = null;
              setDropAt(null);
              if (from === -1) return;
              e.preventDefault();
              const before = onLeadingHalf(
                e.clientX,
                e.clientY,
                e.currentTarget.getBoundingClientRect(),
                vertical,
              );
              s.moveTab(
                s.tabs[from]!.id,
                dropIndex(
                  from,
                  s.tabs.findIndex((t) => t.id === tab.id),
                  before,
                ),
              );
            }}
            // Cleared here as well as on drop, because a drag abandoned outside the strip
            // ends with no drop at all and would otherwise leave the line drawn on a tab
            // nothing is being dragged towards.
            onDragEnd={() => {
              dragging.current = null;
              setDropAt(null);
            }}
            // The single click underneath still runs, and should: double-clicking a
            // background tab moves to it and then renames it, which is the order the
            // two things want to happen in anyway.
            onDoubleClick={() => {
              abandoned.current = false;
              // Seeded with what the tab currently reads, so renaming a tab that is
              // wearing its pane's title starts from that title rather than from blank.
              setRenaming({ tabId: tab.id, value: shown });
            }}
            onMouseEnter={() => setHovered(tab.id)}
            onMouseLeave={() => setHovered((id) => (id === tab.id ? null : id))}
            onFocus={() => setHovered(tab.id)}
            onBlur={() => setHovered((id) => (id === tab.id ? null : id))}
            className="row"
            style={{
              height: "var(--tabstrip-h)",
              padding: vertical ? "0 var(--sp-3)" : "0 11px",
              gap: 7,
              flex: "none",
              // Vertical tabs mark the active one on the edge nearest the panes;
              // horizontal ones underline. Never a fill and a border at once.
              borderBottom: vertical
                ? undefined
                : selected
                  ? "1px solid var(--tervin-accent)"
                  : "1px solid transparent",
              borderLeft:
                vertical && position === "left"
                  ? `2px solid ${selected ? "var(--tervin-accent)" : "transparent"}`
                  : undefined,
              borderRight:
                vertical && position === "right"
                  ? `2px solid ${selected ? "var(--tervin-accent)" : "transparent"}`
                  : undefined,
              background: selected ? "var(--tervin-block-hover)" : "transparent",
              color: selected ? "var(--tervin-ink)" : "var(--tervin-muted)",
              fontFamily: "var(--font-mono)",
              fontSize: "var(--text-meta)",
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
              title={
                anyBell
                  ? "A pane in this tab rang the bell"
                  : running.length > 1
                    ? `${running.length} commands still running, oldest: ${running[0]!.command}`
                    : running.length === 1
                      ? `Still running: ${running[0]!.command}`
                      : finished
                        ? `Finished (${finished.status}): ${finished.command}`
                        : undefined
              }
            />
            <span
              className="truncate"
              // Named in full on hover, because the strip truncates and a pinned name is
              // one someone chose.
              title={tab.titlePinned ? `${shown} · renamed` : shown}
            >
              {shown}
            </span>
            {/* Only when split, and marked as a count: a bare number after the title
                reads as part of the name, which made a new pane look like a rename. */}
            {panes.length > 1 && (
              <span className="dim tabular" title={`${panes.length} panes`}>
                ·{panes.length}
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

      <button
        className="btn btn-ghost btn-xs"
        onClick={addNew}
        title={
          s.appearance.newButtonAction === "pane"
            ? withChord(keymap, "New pane", "pane.new")
            : withChord(keymap, "New tab", "tab.new")
        }
        aria-label={s.appearance.newButtonAction === "pane" ? "New pane" : "New tab"}
        style={{ flex: "none" }}
      >
        +
      </button>

      <div className="grow" />

      {/* Split controls sit next to the panes they act on. Hidden in a vertical strip,
          where there is no room and where they would read as tabs. */}
      {!vertical && (
        <>
          <button
            className="btn btn-ghost btn-xs"
            onClick={() => s.splitFocusedPane("row", makePane())}
            title={withChord(keymap, "Split right", "pane.split.right")}
          >
            Split right
          </button>
          <button
            className="btn btn-ghost btn-xs"
            onClick={() => s.splitFocusedPane("column", makePane())}
            title={withChord(keymap, "Split down", "pane.split.down")}
          >
            Split down
          </button>
          <button
            className="btn btn-ghost btn-xs"
            onClick={() => s.toggleZoom()}
            title={withChord(keymap, "Zoom the focused pane", "pane.zoom")}
            style={{ color: zoomed ? "var(--tervin-accent)" : undefined }}
          >
            Zoom
          </button>
        </>
      )}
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
 * From zellij by way of `docs/COMPETITIVE-SPEC.md` 3.6, and the reason it can exist at
 * all is that the keymap is data with context scoping: the bar asks the same object the
 * key handler resolves against, in the same context, so it cannot name a chord that
 * would not fire. Actions `ACTION_STATUS` marks as reaching nothing are left out —
 * `keymap.ts` has the argument, and a row here would be the same fake parity in the
 * place a user is most likely to trust it.
 *
 * A row inside the bottom chrome rather than anything floating: `docs/DESIGN.md:158`
 * allows nothing fixed-position over terminal output, and this is a thin bar the
 * terminal is laid out above, not a thing laid over it.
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
  const listed = keymap
    .activeIn(context)
    .filter((binding) => ACTION_STATUS[binding.id]?.where === "window");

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
        borderTop: "1px solid var(--tervin-raised)",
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
        title="Hide the keyboard hints. Settings, under Appearance, brings them back."
        onClick={() => useWorkspace.getState().setAppearance({ keyHints: false })}
      >
        Hide
      </button>
    </div>
  );
}

function StatusRail() {
  const s = useWorkspace();
  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;
  const profile = s.agents?.profiles.find((p) => p.id === s.activeProfileId);
  const pane = (() => {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    return tab?.activePaneId ? s.panes[tab.activePaneId] : undefined;
  })();
  const meta = thread?.info?.metadata;
  // What the broadcast covers, named rather than left as "somewhere": the rail is on
  // screen from every surface, including the ones that are not showing the panes.
  const broadcastTab = (() => {
    if (!s.broadcast) return null;
    const tab = s.tabs.find((t) => t.id === s.broadcast!.tabId);
    return tab ? tabDisplayTitle(tab, s.panes) : null;
  })();

  return (
    <footer
      className="row"
      style={{
        height: "var(--statusrail-h)",
        flex: "none",
        padding: "0 var(--sp-6)",
        borderTop: "1px solid var(--tervin-raised)",
        gap: "var(--sp-7)",
        fontSize: "var(--text-meta)",
        color: "var(--tervin-muted)",
      }}
    >
      <span className="truncate" title={pane?.cwd}>
        {s.environment?.shell ?? "shell"} ·{" "}
        {shortenPath(pane?.cwd ?? s.environment?.project_root ?? "")}
      </span>

      <span>{pane?.remote ? "remote" : "local"}</span>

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
          className="tone-amber"
          data-testid="rail-no-blocks"
          title={pane.noBlocksReason}
        >
          no Blocks
        </span>
      )}

      {/* One word, and only while the mode is on. The rail is the workspace's line, not a
          pane's, so it says that broadcast exists somewhere and the tooltip says where —
          the count and the reachability belong to the marks in the panes themselves,
          which are the thing you are looking at when you type. Amber for the reason
          "no Blocks" is: it is not an error, it is a state worth noticing. */}
      {s.broadcast && (
        <span
          className="tone-amber"
          data-testid="rail-broadcast"
          title={`Keystrokes in the ${s.broadcast.paneIds.length} panes of ${
            broadcastTab ? `“${broadcastTab}”` : "that tab"
          } go to all of them. Panes in other tabs are unaffected.`}
        >
          broadcast
        </span>
      )}

      {s.gitStatus && (
        <span className="tabular">
          {s.gitStatus.branch ?? "detached"}
          {s.gitStatus.ahead > 0 && ` ↑${s.gitStatus.ahead}`}
          {s.gitStatus.behind > 0 && ` ↓${s.gitStatus.behind}`}
          {s.gitStatus.operation_in_progress && ` · ${s.gitStatus.operation_in_progress}`}
        </span>
      )}

      <div className="grow" />

      {profile && (
        <span title={profile.sensitive ? "Shared or work account" : undefined}>
          {profile.name}
          {profile.sensitive && <span className="tone-amber"> · shared</span>}
        </span>
      )}

      {thread && (
        <span className={`tone-${toneForState(thread.state)}`}>
          {thread.state.replace(/_/g, " ")}
        </span>
      )}

      {meta?.model && <span className="tabular">{meta.model}</span>}
      {meta?.resume_id && <span className="tabular dim">resumable</span>}
      <span className="tabular">{s.blocks.length} blocks</span>
    </footer>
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
  return "No host was reported for this pane. An ssh session whose far side has no shell integration reports none either, so it counts as this machine.";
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
      <span className="dot dot-amber" />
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

function Notices() {
  const s = useWorkspace();
  return (
    <div style={{ flex: "none", borderBottom: "1px solid var(--tervin-raised)" }}>
      {/* Above the notices, because these are the only rows that ask something. A
          question sitting under three dismissible sentences is a question that gets
          missed, and an unanswered clipboard request is a program still waiting. */}
      {s.clipboardRequests.map((request) => (
        <ClipboardRequestRow key={request.id} request={request} />
      ))}
      {s.notices.map((notice, i) => (
        <div
          key={notice}
          data-testid="notice"
          className="row"
          style={{
            padding: "var(--sp-2) var(--sp-6)",
            background: "var(--tervin-block-hover)",
            fontSize: "var(--text-meta)",
          }}
        >
          <span className="dot dot-amber" />
          <span className="grow selectable" style={{ textWrap: "pretty" }}>
            {notice}
          </span>
          <button
            className="btn btn-xs btn-ghost"
            data-testid="notice-dismiss"
            onClick={() => s.dismissNotice(i)}
          >
            Dismiss
          </button>
        </div>
      ))}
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
  s.setPendingTabClose({
    tabId,
    title: tabDisplayTitle(tab, s.panes),
    running,
    unobserved,
  });
}

/**
 * Run a keymap action.
 *
 * Returns whether it was handled. An unhandled action falls through to the
 * program in the pane, which is what keeps vim, emacs and readline working.
 */
function runAction(action: string, pane: string | null): boolean {
  const s = useWorkspace.getState();

  switch (action) {
    case "pane.new":
    case "tab.new":
      s.setSurface("terminal");
      s.addPane(makePane());
      return true;
    case "pane.split.right":
      s.setSurface("terminal");
      s.splitFocusedPane("row", makePane());
      return true;
    case "pane.split.down":
      s.setSurface("terminal");
      s.splitFocusedPane("column", makePane());
      return true;
    case "pane.close":
      if (pane) s.removePane(pane);
      return true;
    // The tab and everything in it, which ⌘W above cannot express: it removes one pane,
    // and a tab with panes left keeps them. Handled even when there is no tab to close —
    // there is no shell to hand ⇧⌘W to either.
    case "tab.close":
      if (s.activeTabId) requestCloseTab(s.activeTabId);
      return true;
    // The tab moves and the selection stays on it, so pressing ⌘⌥→ three times moves one
    // tab three places. Acting on the tab at the new index instead would move a different
    // tab on every press, which looks like a shuffle rather than a move.
    //
    // Handled at either end as well, for the reason ⇧⌘W is handled with no tab: the chord
    // is bound, and a bound chord that sometimes reaches the shell instead sends ⌘⌥→ into
    // whatever is running there, which is not a better answer than doing nothing.
    case "tab.move.prev":
    case "tab.move.next": {
      const index = s.tabs.findIndex((t) => t.id === s.activeTabId);
      if (index >= 0) {
        s.moveTab(s.tabs[index]!.id, index + (action === "tab.move.next" ? 1 : -1));
      }
      return true;
    }
    case "pane.focus.next":
      s.focusAdjacentPane(true);
      return true;
    case "pane.focus.prev":
      s.focusAdjacentPane(false);
      return true;
    case "pane.swap":
      s.swapFocusedPane();
      return true;
    case "pane.zoom":
      s.toggleZoom();
      return true;
    case "pane.duplicate": {
      const current = pane ? s.panes[pane] : undefined;
      // Nothing focused is nothing to duplicate, and the alternative — a fresh shell in
      // the project root — is ⌘T wearing this chord's name. Declined rather than done
      // silently; with no pane there is no program the key could have reached anyway,
      // so falling through costs nothing.
      if (!current) return false;
      s.splitFocusedPane("row", duplicateOf(current));
      return true;
    }
    // The pane keeps its shell, its scrollback and its Blocks; only where it is drawn
    // changes. Handled even when the store declines — it declines by saying why, and a
    // chord that sometimes reached the shell instead would send ⌥⌘T into whatever is
    // running there.
    case "pane.detach":
      if (pane) s.detachPane(pane);
      return true;

    // Deselects rather than creating anything. A Thread exists once it is started
    // with a prompt, so this puts the composer back into the state where sending
    // starts one — and it works while another Thread is running, which was the
    // part that had no route at all.
    case "thread.new":
      s.startNewThread();
      s.setSurface("agents");
      s.setInspectorTab("thread");
      return true;

    case "palette.open":
      s.setPalette(true);
      return true;
    case "search.open":
      s.setSurface("terminal");
      s.setSearch(true);
      return true;
    case "keybindings.reference":
      s.setReference(true);
      return true;
    case "overlay.close":
      s.setPalette(false);
      s.setSearch(false);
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
      // Escape is the cancel. Left out, the close question would keep `overlayOpen`
      // true — the terminal has given up the keyboard, so the one key that reliably
      // dismisses a dialog would be consumed here and do nothing.
      s.setPendingTabClose(null);
      // The same for the remote-install question, and Escape is "not now" rather than
      // "never": a key pressed to get a sheet off the screen is not an answer about a
      // machine, and recording one would be putting words in someone's mouth.
      s.answerRemoteIntegration("later", null);
      return true;

    case "settings.open":
      s.setSettings(true);
      return true;

    case "surface.terminal":
      s.setSurface("terminal");
      return true;
    case "surface.plan":
      s.setSurface("plan");
      return true;
    case "surface.agents":
      s.setSurface("agents");
      return true;
    case "surface.review":
      s.setSurface("review");
      return true;
    case "surface.history":
      s.setSurface("history");
      return true;
    // With surfaces there is no inspector to toggle; these switch surface, which
    // is the same intent expressed in a two-column layout.
    case "commands.history":
      s.setCommandHistory(true);
      return true;
    case "commands.saved":
      s.setSavedCommands(true);
      return true;
    // Opened whether or not the list is on and whether or not it has anything in it. The
    // overlay says which of those it is; a chord that quietly did nothing would leave a
    // user pressing it again, and the case worth hearing about — the setting is off, so
    // nothing is being kept — is exactly the one where nothing appears.
    case "paste.history":
      s.setPasteHistory(true);
      return true;
    case "directory.jump":
      s.setDirectoryJump(true);
      return true;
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
      if (!pane) return false;
      s.setCompletionMenu({
        paneId: pane,
        line: currentLine(pane),
        // The pane's own directory, not the project's: `git checkout ` completes to the
        // branches of the repository it was asked from.
        cwd: s.panes[pane]?.cwd ?? null,
      });
      return true;
    }
    case "connections.open":
      // Previously switched surface, which quietly meant the Connections panel — SSH
      // hosts, tmux sessions, serial ports — was written and never reachable.
      s.setConnections(true);
      return true;
    case "inspector.toggle":
      s.setSurface(s.surface === "agents" ? "terminal" : "agents");
      return true;
    case "rail.toggle":
      s.setSurface(s.surface === "review" ? "terminal" : "review");
      return true;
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
      return true;

    case "agent.stop":
      if (s.activeThreadId) void api.threadInterrupt(s.activeThreadId).catch(() => {});
      return true;
    // `agent.approve` is deliberately absent, and `ACTION_STATUS` carries the sentence
    // a row shows instead of a chord. It switched surface here — under an approval
    // sheet that is already covering the screen whenever there is a request to answer —
    // so the keystroke was consumed, nothing was approved, and the product's one surface
    // whose whole point is that a gate is real said nothing at all.
    case "agent.profile":
      // The menu the key cap is drawn in, not Settings. Toggled rather than opened, so
      // the chord that summons it also dismisses it.
      s.setProfileMenu(!s.profileMenuOpen);
      return true;

    // A toggle, because the chord is a way out of the mode as well as the way in — the
    // other being Escape. Handled either way, including the refusal: the pane says why it
    // declined, and a chord that fell through to the shell instead would send ⇧⌘Space
    // into whatever is running there.
    case "scrollback.vi": {
      if (!pane) return false;
      const outcome = toggleScrollback(pane);
      // Said rather than left as nothing happening. The alternate screen is the case that
      // matters: `vim` is running, the chord looks broken, and the reason is that there is
      // no scrollback there to move a cursor over.
      if (outcome.kind === "refused") s.pushNotice(outcome.reason);
      return true;
    }

    case "terminal.clear":
      if (pane) clearPane(pane);
      return true;
    case "terminal.selectAll":
      if (pane) selectAllInPane(pane);
      return true;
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
      if (!pane) return true;
      const outcome = goToBlock(pane, action === "block.next");
      if (outcome.kind === "no-integration") {
        // The pane's own sentence, which is also the one it raised when the shell
        // started — so `pushNotice` recognises it and the answer stays at one entry.
        s.pushNotice(outcome.reason);
      } else if (outcome.kind === "no-marks") {
        s.pushNotice(
          "No command boundaries have been recorded in this pane yet, so there is nothing to move between.",
        );
      }
      // `at-end` says nothing: the first or last command is already on screen.
      return true;
    }

    case "terminal.zoomIn":
      s.setAppearance({ fontSize: Math.min(s.appearance.fontSize + 1, 32) });
      return true;
    case "terminal.zoomOut":
      s.setAppearance({ fontSize: Math.max(s.appearance.fontSize - 1, 9) });
      return true;
    case "terminal.zoomReset":
      s.setAppearance({ fontSize: 13 });
      return true;

    default:
      // Unhandled: the keystroke belongs to whatever is running.
      return false;
  }
}

// ------------------------------------------------------------------ helpers

export function toneForState(state: api.ThreadState): string {
  if (["awaiting_input", "waiting_for_permission", "review_required"].includes(state))
    return "amber";
  if (state === "completed") return "green";
  if (["failed", "interrupted", "disconnected"].includes(state)) return "red";
  if (state === "unknown" || state === "idle") return "muted";
  return "teal";
}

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
 */
async function chooseProject(s: ReturnType<typeof useWorkspace.getState>) {
  try {
    const picked = await open({
      directory: true,
      multiple: false,
      title: "Open a project",
      defaultPath: s.environment?.project_root ?? undefined,
    });
    if (typeof picked !== "string") return;
    await api.setProjectRoot(picked);
    await s.refreshEnvironment();
    // The index is rebuilt on the Rust side; git and Blocks are scoped to the
    // project and would otherwise still describe the previous one.
    await s.refreshGit();
    await s.refreshBlocks();
  } catch (e) {
    s.pushNotice(describeError(e));
  }
}

export function shortenPath(path: string): string {
  if (!path) return "";
  const parts = path.split("/").filter(Boolean);
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`;
}
